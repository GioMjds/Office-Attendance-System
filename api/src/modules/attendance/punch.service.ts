import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { and } from '@prisma/orm-postgres/orm-client';
import { DateTime } from 'luxon';
import { PrismaService } from '../../database/prisma.service.js';
import { ClockService } from '../../common/time/clock.service.js';
import { workDate } from '../../common/time/work-date.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { AuditService, type DbTransaction } from '../audit/audit.service.js';
import {
  isoWeekdayOf,
  SchedulesService,
  type ResolvedSchedule,
} from '../schedules/schedules.service.js';
import {
  AdjustmentRecordedPayload,
  PunchRecordedPayload,
} from './attendance.events.js';
import { AttendanceService } from './attendance.service.js';
import type { AdjustmentInput, ClockPunchInput } from './attendance.schema.js';
import { mapDay, mapPunch } from './attendance.utils.js';
import { assertWorkDateUnlocked } from './domain/period-guards.js';
import {
  exceedsMaxSession,
  isFutureTimestamp,
} from './domain/punch-guards.js';
import {
  conflict,
  notFound,
  unprocessable,
} from '../../common/errors/domain.exception.js';

@Injectable()
export class PunchService {
  private readonly logger = new Logger(PunchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly attendance: AttendanceService,
    private readonly schedules: SchedulesService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly events: EventEmitter2,
  ) {}

  async clockIn(actor: AuthenticatedActor, input: ClockPunchInput) {
    const employeeId = actor.employeeId;
    const now = this.clock.now();
    const result = await this.prisma.db.transaction(async (tx) => {
      const employee = await this.lockEmployee(tx, employeeId);
      const replayed = await this.replay(tx, employeeId, input.idempotencyKey);
      if (replayed) return replayed;

      const office = await this.officeOrThrow(tx, employee.officeId);
      const { schedule, resolvedWorkDate } = await this.resolveForClockIn(
        tx,
        employeeId,
        office.timezone,
        now,
      );
      await assertWorkDateUnlocked(tx, employeeId, resolvedWorkDate);

      const latest = await this.latestPunch(tx, employeeId);
      if (latest?.type === 'in')
        throw conflict(
          'OPEN_SESSION_EXISTS',
          'You already have an open clock-in.',
        );

      const punch = await tx.orm.public.Punch.create({
        employeeId,
        type: 'in',
        occurredAt: now,
        workDate: resolvedWorkDate,
        source: 'web',
        idempotencyKey: input.idempotencyKey,
      });
      const day = await this.attendance.recomputeDay(
        tx,
        employeeId,
        resolvedWorkDate,
        schedule,
      );
      return { punch: mapPunch(punch), day: mapDay(day) };
    });
    await this.emitQuiet('punch.recorded', {
      punchId: result.punch.id,
      employeeId,
      workDate: result.day.workDate,
    } satisfies PunchRecordedPayload);
    return result;
  }

  async clockOut(actor: AuthenticatedActor, input: ClockPunchInput) {
    const employeeId = actor.employeeId;
    const now = this.clock.now();
    const result = await this.prisma.db.transaction(async (tx) => {
      await this.lockEmployee(tx, employeeId);
      const replayed = await this.replay(tx, employeeId, input.idempotencyKey);
      if (replayed) return replayed;

      const latest = await this.latestPunch(tx, employeeId);
      if (!latest || latest.type !== 'in')
        throw conflict('NO_OPEN_SESSION', 'No open clock-in to close.');
      const resolvedWorkDate = latest.workDate; // overnight tail belongs to start date
      if (now.getTime() < latest.occurredAt.getTime())
        throw unprocessable(
          'PUNCH_OUT_OF_ORDER',
          'Clock-out cannot precede clock-in.',
        );
      if (exceedsMaxSession(latest.occurredAt, now))
        throw unprocessable(
          'SESSION_TOO_LONG',
          'This session exceeds the 16-hour maximum. Ask HR to correct it.',
        );

      await assertWorkDateUnlocked(tx, employeeId, resolvedWorkDate);
      const schedule = await this.schedules.resolveSchedule(
        employeeId,
        resolvedWorkDate,
        tx,
      );

      const punch = await tx.orm.public.Punch.create({
        employeeId,
        type: 'out',
        occurredAt: now,
        workDate: resolvedWorkDate,
        source: 'web',
        idempotencyKey: input.idempotencyKey,
      });
      const day = await this.attendance.recomputeDay(
        tx,
        employeeId,
        resolvedWorkDate,
        schedule,
      );
      return { punch: mapPunch(punch), day: mapDay(day) };
    });
    await this.emitQuiet('punch.recorded', {
      punchId: result.punch.id,
      employeeId,
      workDate: result.day.workDate,
    } satisfies PunchRecordedPayload);
    return result;
  }

  async adjust(actor: AuthenticatedActor, input: AdjustmentInput) {
    const targetId = input.employeeId;
    const occurredAt = new Date(input.occurredAt);
    const result = await this.prisma.db.transaction(async (tx) => {
      await this.lockEmployee(tx, targetId);
      const replayed = await this.replay(tx, targetId, input.idempotencyKey);
      if (replayed) return replayed;

      if (isFutureTimestamp(occurredAt, this.clock.now()))
        throw unprocessable(
          'PUNCH_TIME_IN_FUTURE',
          'Adjustment time cannot be in the future.',
        );

      const wd = input.workDate;
      const dayPunches = await tx.orm.public.Punch.where({
        employeeId: targetId,
        workDate: wd,
      })
        .orderBy((p) => p.occurredAt.asc())
        .all();
      const counterpart =
        input.type === 'out'
          ? [...dayPunches]
              .reverse()
              .find(
                (p) => p.type === 'in' && p.occurredAt < occurredAt,
              )
          : dayPunches.find(
              (p) => p.type === 'out' && p.occurredAt > occurredAt,
            );
      if (
        counterpart &&
        ((input.type === 'out' &&
          exceedsMaxSession(counterpart.occurredAt, occurredAt)) ||
          (input.type === 'in' &&
            exceedsMaxSession(occurredAt, counterpart.occurredAt)))
      )
        throw unprocessable(
          'SESSION_TOO_LONG',
          'This adjustment would create a session over the 16-hour maximum.',
        );
      const schedule = await this.schedules.resolveSchedule(targetId, wd, tx);
      const existingDay = await tx.orm.public.AttendanceDay.where({
        employeeId: targetId,
        workDate: wd,
      }).first();
      const scheduled =
        schedule !== null && schedule.workingDays.includes(isoWeekdayOf(wd));
      if (!scheduled && !existingDay)
        throw unprocessable(
          'NO_SCHEDULE_FOR_DATE',
          'No shift assignment covers this date for the employee.',
        );

      await assertWorkDateUnlocked(tx, targetId, wd);
      const punch = await tx.orm.public.Punch.create({
        employeeId: targetId,
        type: input.type,
        occurredAt,
        workDate: wd,
        source: 'adjustment',
        idempotencyKey: input.idempotencyKey,
        reason: input.reason,
        adjustedById: actor.employeeId,
      });
      await this.audit.record(tx, {
        actorId: actor.employeeId,
        action: 'punch.adjusted',
        entity: 'punch',
        entityId: punch.id,
        after: {
          type: input.type,
          occurredAt: occurredAt.toISOString(),
          workDate: wd,
          reason: input.reason,
        },
      });
      const day = await this.attendance.recomputeDay(
        tx,
        targetId,
        wd,
        schedule,
      );
      return { punch: mapPunch(punch), day: mapDay(day) };
    });
    await this.emitQuiet('adjustment.recorded', {
      punchId: result.punch.id,
      employeeId: targetId,
      workDate: result.day.workDate,
      adjustedById: actor.employeeId,
    } satisfies AdjustmentRecordedPayload);
    return result;
  }

  private async lockEmployee(tx: DbTransaction, employeeId: string) {
    const employee = await tx.orm.public.Employee.where({ id: employeeId })
      .forUpdate()
      .first();
    if (!employee)
      throw unprocessable('EMPLOYEE_NOT_FOUND', 'Employee not found.');
    return employee;
  }

  private async replay(
    tx: DbTransaction,
    employeeId: string,
    idempotencyKey: string,
  ) {
    const punch = await tx.orm.public.Punch.where((p) =>
      and(p.employeeId.eq(employeeId), p.idempotencyKey.eq(idempotencyKey)),
    ).first();
    if (!punch) return null;
    const day = await tx.orm.public.AttendanceDay.where({
      employeeId,
      workDate: punch.workDate,
    }).first();
    if (!day)
      throw notFound('ATTENDANCE_DAY_NOT_FOUND', 'Attendance day not found.');
    return { punch: mapPunch(punch), day: mapDay(day) };
  }

  private async latestPunch(tx: DbTransaction, employeeId: string) {
    return tx.orm.public.Punch.where({ employeeId })
      .orderBy((p) => p.occurredAt.desc())
      .orderBy((p) => p.createdAt.desc())
      .first();
  }

  private async resolveForClockIn(
    tx: DbTransaction,
    employeeId: string,
    timezone: string,
    now: Date,
  ): Promise<{ schedule: ResolvedSchedule; resolvedWorkDate: string }> {
    const local = DateTime.fromJSDate(now, { zone: timezone });
    const today = local.toISODate();
    const yesterday = local.minus({ days: 1 }).toISODate();
    if (!today || !yesterday)
      throw unprocessable(
        'NO_SCHEDULE_FOR_DATE',
        'Could not determine the work date.',
      );
    const candidate =
      (await this.schedules.resolveSchedule(employeeId, today, tx)) ??
      (await this.schedules.resolveSchedule(employeeId, yesterday, tx));
    if (!candidate)
      throw unprocessable(
        'NO_SCHEDULE_FOR_DATE',
        'No shift assignment covers this date.',
      );
    const resolvedWorkDate = workDate(now, timezone, candidate);
    const schedule = await this.schedules.resolveSchedule(
      employeeId,
      resolvedWorkDate,
      tx,
    );
    if (
      !schedule ||
      !schedule.workingDays.includes(isoWeekdayOf(resolvedWorkDate))
    )
      throw unprocessable(
        'NO_SCHEDULE_FOR_DATE',
        'No shift assignment covers this date.',
      );
    return { schedule, resolvedWorkDate };
  }

  private async officeOrThrow(tx: DbTransaction, officeId: string) {
    const office = await tx.orm.public.Office.where({ id: officeId }).first();
    if (!office) throw unprocessable('OFFICE_NOT_FOUND', 'Office not found.');
    return office;
  }

  private async emitQuiet(event: string, payload: unknown) {
    try {
      await this.events.emitAsync(event, payload);
    } catch (err) {
      this.logger.warn(
        `Failed to emit ${event}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

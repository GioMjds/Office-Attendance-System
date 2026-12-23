import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DateTime } from 'luxon';
import { PrismaService } from '../../database/prisma.service.js';
import {
  notFound,
  unprocessable,
} from '../../common/errors/domain.exception.js';
import { ClockService } from '../../common/time/clock.service.js';
import { workDate } from '../../common/time/work-date.js';
import {
  paginatedResult,
  resolvePagination,
  type PaginatedResult,
} from '../../common/pagination/pagination.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { ScopeService } from '../access/scope.service.js';
import type { DbTransaction } from '../audit/audit.service.js';
import {
  buildShiftSnapshot,
  SchedulesService,
  type ResolvedSchedule,
} from '../schedules/schedules.service.js';
import { calculateAttendanceDay } from './domain/attendance-calculator.js';
import { isDateInLockedPeriod } from './domain/period-guards.js';
import { shiftWindow } from './domain/shift-window.js';
import type { IncompleteDayPayload } from './attendance.events.js';
import {
  currentResponseSchema,
  type ListDaysQuery,
  type ListPunchesQuery,
} from './attendance.schema.js';
import {
  ShiftSnapshotRow,
  AttendanceDayRow,
  PunchRow,
} from './attendance.types.js';
import { isVisible, mapDay, mapPunch } from './attendance.utils.js';
import { toDateOnly } from '../../common/utils/date-only.js';

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly schedules: SchedulesService,
    private readonly scopes: ScopeService,
    private readonly clock: ClockService,
    private readonly config: ConfigService,
    private readonly events: EventEmitter2,
  ) {}

  private cutoffMinutes(): number {
    return this.config.getOrThrow<number>('ATTENDANCE_CUTOFF_MINUTES');
  }

  async recomputeDay(
    tx: DbTransaction,
    employeeId: string,
    workDate: string,
    schedule: ResolvedSchedule | null,
  ) {
    const employee = await tx.orm.public.Employee.where({
      id: employeeId,
    }).first();
    if (!employee)
      throw unprocessable('EMPLOYEE_NOT_FOUND', 'Employee not found.');
    const officeId = schedule?.officeId ?? employee.officeId;

    const punches = await tx.orm.public.Punch.where({ employeeId, workDate })
      .orderBy((p) => p.occurredAt.asc())
      .orderBy((p) => p.createdAt.asc())
      .all();

    const existing = await tx.orm.public.AttendanceDay.where({
      employeeId,
      workDate,
    }).first();

    let shift: ShiftSnapshotRow;

    if (existing) {
      shift = existing.shift as ShiftSnapshotRow;
    } else {
      if (schedule === null)
        throw unprocessable(
          'NO_SCHEDULE_FOR_DATE',
          'No shift assignment covers this date.',
        );
      shift = buildShiftSnapshot(schedule);
    }

    const isHoliday = await this.schedules.isHoliday(officeId, workDate, tx);
    const isOnLeave = await this.hasApprovedLeave(tx, employeeId, workDate);

    const result = calculateAttendanceDay({
      punches: punches.map((p) => ({
        type: p.type as 'in' | 'out',
        occurredAt: p.occurredAt,
      })),
      shift: {
        startTime: shift.startTime,
        endTime: shift.endTime,
        crossesMidnight: shift.crossesMidnight,
        graceMinutes: shift.graceMinutes,
        timezone: shift.timezone,
      },
      workDate,
      isHoliday,
      isOnLeave,
      now: this.clock.now(),
      cutoffMinutes: this.cutoffMinutes(),
    });

    if (existing) {
      const updated = await tx.orm.public.AttendanceDay.where({
        id: existing.id,
      }).update({
        firstIn: result.firstIn,
        lastOut: result.lastOut,
        workedMinutes: result.workedMinutes,
        lateMinutes: result.lateMinutes,
        status: result.status,
      });
      if (!updated)
        throw notFound('ATTENDANCE_DAY_NOT_FOUND', 'Attendance day not found.');
      return updated;
    }

    return tx.orm.public.AttendanceDay.create({
      employeeId,
      workDate,
      shift,
      firstIn: result.firstIn,
      lastOut: result.lastOut,
      workedMinutes: result.workedMinutes,
      lateMinutes: result.lateMinutes,
      status: result.status,
    });
  }

  async reconcileDueDays(now: Date): Promise<number> {
    const cutoff = this.cutoffMinutes();
    const offices = await this.prisma.db.orm.public.Office.orderBy((o) =>
      o.name.asc(),
    ).all();
    let processed: number = 0;
    for (const office of offices) {
      const local = DateTime.fromJSDate(now, { zone: office.timezone });
      const today = local.toISODate();
      const yesterday = local.minus({ days: 1 }).toISODate();
      if (!today || !yesterday) continue;
      for (const workDate of [today, yesterday]) {
        const due = await this.schedules.scheduledEmployees(
          office.id,
          workDate,
        );
        for (const { employeeId, schedule } of due) {
          let win;
          try {
            win = shiftWindow(workDate, schedule, cutoff);
          } catch {
            continue;
          }
          if (!(now.getTime() > win.cutoffEnd.getTime())) continue;
          let incomplete = false;
          await this.prisma.db.transaction(async (tx) => {
            const lockedEmployee = await tx.orm.public.Employee.where({
              id: employeeId,
            })
              .forUpdate()
              .first();
            if (!lockedEmployee) return;
            const day = await tx.orm.public.AttendanceDay.where({
              employeeId,
              workDate,
            }).first();
            if (day?.locked) return;
            const periods = await tx.orm.public.PayPeriod.all();
            if (isDateInLockedPeriod(workDate, periods)) return;
            const recomputed = await this.recomputeDay(
              tx,
              employeeId,
              workDate,
              schedule,
            );
            incomplete = recomputed.status === 'incomplete';
            processed++;
          });
          if (incomplete) {
            await this.emitQuiet('attendance.incomplete', {
              employeeId,
              workDate,
            } satisfies IncompleteDayPayload);
          }
        }
      }
    }
    this.logger.log(`reconcileDueDays processed ${processed} day(s)`);
    return processed;
  }

  async getCurrent(actor: AuthenticatedActor) {
    const employeeId = actor.employeeId;
    const latest = await this.prisma.db.orm.public.Punch.where({ employeeId })
      .orderBy((p) => p.occurredAt.desc())
      .orderBy((p) => p.createdAt.desc())
      .first();
    const openPunch = latest?.type === 'in' ? latest : null;

    let dayWorkDate = openPunch?.workDate;
    if (!dayWorkDate) {
      const employee = await this.prisma.db.orm.public.Employee.where({
        id: employeeId,
      }).first();
      if (!employee)
        return currentResponseSchema.parse({ openPunch: null, day: null });
      const office = await this.prisma.db.orm.public.Office.where({
        id: employee.officeId,
      }).first();
      const timezone = office?.timezone ?? 'UTC';
      const now = this.clock.now();
      const local = DateTime.fromJSDate(now, { zone: timezone });
      const today = local.toISODate();
      if (!today)
        return currentResponseSchema.parse({ openPunch: null, day: null });
      const yesterday = local.minus({ days: 1 }).toISODate();
      const candidate =
        (await this.schedules.resolveSchedule(employeeId, today)) ??
        (yesterday !== null
          ? await this.schedules.resolveSchedule(employeeId, yesterday)
          : null);
      dayWorkDate = candidate ? workDate(now, timezone, candidate) : today;
    }

    const day = await this.prisma.db.orm.public.AttendanceDay.where({
      employeeId,
      workDate: dayWorkDate,
    }).first();
    return currentResponseSchema.parse({
      openPunch: openPunch ? mapPunch(openPunch) : null,
      day: day ? mapDay(day) : null,
    });
  }

  async listDays(
    actor: AuthenticatedActor,
    query: ListDaysQuery,
  ): Promise<PaginatedResult<unknown>> {
    let rows: AttendanceDayRow[] = [];
    const visible = await this.visibleEmployeeIds(actor);
    if (query.employeeId) {
      if (visible === null || visible.includes(query.employeeId))
        rows = await this.prisma.db.orm.public.AttendanceDay.where({
          employeeId: query.employeeId,
        }).all();
    } else if (visible === null) {
      rows = await this.prisma.db.orm.public.AttendanceDay.orderBy((d) =>
        d.workDate.desc(),
      ).all();
    } else {
      for (const id of visible)
        rows.push(
          ...(await this.prisma.db.orm.public.AttendanceDay.where({
            employeeId: id,
          }).all()),
        );
    }
    const from = query.from;
    const to = query.to;
    if (from !== undefined) rows = rows.filter((r) => r.workDate >= from);
    if (to !== undefined) rows = rows.filter((r) => r.workDate <= to);
    rows.sort((a, b) => b.workDate.localeCompare(a.workDate));
    const page = resolvePagination(query);
    const slice = rows.slice(page.offset, page.offset + page.limit);
    return paginatedResult(slice.map(mapDay), rows.length, page);
  }

  async getDay(
    actor: AuthenticatedActor,
    employeeId: string,
    workDate: string,
  ) {
    const employee = await this.prisma.db.orm.public.Employee.where({
      id: employeeId,
    }).first();
    if (!employee || !isVisible(this.scopes.forActor(actor), employee))
      throw notFound('ATTENDANCE_DAY_NOT_FOUND', 'Attendance day not found.');

    const day = await this.prisma.db.orm.public.AttendanceDay.where({
      employeeId,
      workDate,
    }).first();
    if (!day)
      throw notFound('ATTENDANCE_DAY_NOT_FOUND', 'Attendance day not found.');
    return mapDay(day);
  }

  async listPunches(
    actor: AuthenticatedActor,
    query: ListPunchesQuery,
  ): Promise<PaginatedResult<unknown>> {
    let rows: PunchRow[] = [];
    const visible = await this.visibleEmployeeIds(actor);
    if (query.employeeId) {
      if (visible === null || visible.includes(query.employeeId))
        rows = await this.prisma.db.orm.public.Punch.where({
          employeeId: query.employeeId,
        }).all();
    } else if (visible === null) {
      rows = await this.prisma.db.orm.public.Punch.all();
    } else {
      for (const id of visible)
        rows.push(
          ...(await this.prisma.db.orm.public.Punch.where({
            employeeId: id,
          }).all()),
        );
    }
    const workDate = query.workDate;
    if (workDate !== undefined)
      rows = rows.filter((r) => r.workDate === workDate);
    rows.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    const page = resolvePagination(query);
    const slice = rows.slice(page.offset, page.offset + page.limit);
    return paginatedResult(slice.map(mapPunch), rows.length, page);
  }

  private async visibleEmployeeIds(
    actor: AuthenticatedActor,
  ): Promise<string[] | null> {
    const scope = this.scopes.forActor(actor);
    if (scope.kind === 'all') return null;
    if (scope.kind === 'self') return [scope.actorId];
    const reports = await this.prisma.db.orm.public.Employee.where({
      managerId: scope.actorId,
    }).all();
    return [scope.actorId, ...reports.map((r) => r.id)];
  }

  private async hasApprovedLeave(
    tx: DbTransaction,
    employeeId: string,
    workDate: string,
  ): Promise<boolean> {
    const rows = await tx.orm.public.LeaveRequest.where({ employeeId }).all();
    return rows.some(
      (r) =>
        r.status === 'approved' &&
        toDateOnly(r.startDate) <= workDate &&
        workDate <= toDateOnly(r.endDate),
    );
  }

  private async emitQuiet(event: string, payload: unknown) {
    try {
      await this.events.emitAsync(event, payload);
    } catch (error) {
      this.logger.warn(
        `Failed to emit ${event}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

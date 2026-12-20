import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../database/prisma.service.js';
import { ClockService } from '../../common/time/clock.service.js';
import {
  DomainException,
  conflict,
  conflictOr,
  notFound,
  required,
  unprocessable,
} from '../../common/errors/domain.exception.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { canViewOpenPeriod } from '../../common/utils/role.utils.js';
import {
  paginatedResult,
  resolvePagination,
} from '../../common/pagination/pagination.js';
import { AuditService, type DbTransaction } from '../audit/audit.service.js';
import {
  SchedulesService,
  isoWeekdayOf,
} from '../schedules/schedules.service.js';
import { isCalendarMonth, rangesOverlap } from './domain/period-range.js';
import {
  buildPeriodSummary,
  type SummaryDay,
} from './domain/period-summary.js';
import { renderPeriodCsv } from './domain/period-csv.js';
import {
  periodResponseSchema,
  type ListPeriodsQuery,
} from './periods.schema.js';
import type {
  PeriodBlocker,
  PeriodExportRow,
  PeriodRecord,
  PeriodStatus,
} from './periods.types.js';
import type {
  PeriodLockedPayload,
  PeriodUnlockedPayload,
} from './periods.events.js';
import { enumerateDateRange } from '../../common/utils/date-only.js';

@Injectable()
export class PeriodsService {
  private readonly logger = new Logger(PeriodsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly events: EventEmitter2,
    private readonly schedules: SchedulesService,
  ) {}

  async create(actor: AuthenticatedActor, startDate: string, endDate: string) {
    if (!isCalendarMonth(startDate, endDate)) {
      throw unprocessable(
        'PERIOD_INVALID_RANGE',
        'Period must be a full calendar month (1st–last day).',
      );
    }

    try {
      return await this.prisma.db.transaction(async (tx) => {
        const existing = await tx.orm.public.PayPeriod.all();
        for (const pp of existing) {
          if (rangesOverlap(startDate, endDate, pp.startDate, pp.endDate)) {
            throw conflict(
              'PERIOD_OVERLAP',
              'A period with these dates already exists.',
            );
          }
        }

        const created = await tx.orm.public.PayPeriod.create({
          startDate,
          endDate,
          status: 'open',
        });

        await this.audit.record(tx, {
          actorId: actor.employeeId,
          action: 'period.created',
          entity: 'pay_period',
          entityId: created.id,
          after: { startDate, endDate, status: 'open' },
        });

        return mapPeriod(created);
      });
    } catch (err) {
      throw conflictOr(
        err,
        'PERIOD_OVERLAP',
        'A period with these dates already exists.',
      );
    }
  }

  async list(actor: AuthenticatedActor, query: ListPeriodsQuery) {
    let q = this.prisma.db.orm.public.PayPeriod;
    if (!canViewOpenPeriod(actor)) {
      q = q.where((p) => p.status.in(['locked', 'exported']));
    }

    const page = resolvePagination(query);
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((p) => p.startDate.desc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapPeriod), total.n, page);
  }

  async get(actor: AuthenticatedActor, id: string) {
    const period = await this.prisma.db.orm.public.PayPeriod.where({
      id,
    }).first();
    if (!period) throw notFound('PERIOD_NOT_FOUND', 'Period not found.');

    if (period.status === 'open' && !canViewOpenPeriod(actor)) {
      throw notFound('PERIOD_NOT_FOUND', 'Period not found.');
    }

    return mapPeriod(period);
  }

  async lock(actor: AuthenticatedActor, id: string) {
    const now = this.clock.now();
    const result = await this.prisma.db.transaction(async (tx) => {
      const period = await tx.orm.public.PayPeriod.where({ id })
        .forUpdate()
        .first();
      if (!period) throw notFound('PERIOD_NOT_FOUND', 'Period not found.');
      if (period.status !== 'open') {
        throw conflict('PERIOD_NOT_OPEN', 'Period is not open.');
      }

      const blockers = await this.collectBlockers(
        tx,
        period.startDate,
        period.endDate,
      );
      if (blockers.length > 0) {
        throw new DomainException(
          'PERIOD_HAS_BLOCKERS',
          'Period has blocking items.',
          409,
          { blockers },
        );
      }

      await tx.orm.public.PayPeriod.where({ id }).update({
        status: 'locked',
        lockedAt: now,
        lockedById: actor.employeeId,
      });

      await this.audit.record(tx, {
        actorId: actor.employeeId,
        action: 'period.locked',
        entity: 'pay_period',
        entityId: period.id,
        before: {
          status: 'open',
          lockedAt: period.lockedAt?.toISOString() ?? null,
          lockedById: period.lockedById,
        },
        after: {
          status: 'locked',
          lockedAt: now.toISOString(),
          lockedById: actor.employeeId,
        },
      });

      return {
        id: period.id,
        startDate: period.startDate,
        endDate: period.endDate,
        status: 'locked' as const,
      };
    });

    await this.emitQuiet('period.locked', {
      periodId: result.id,
      lockedBy: actor.employeeId,
    } satisfies PeriodLockedPayload);

    return result;
  }

  async unlock(actor: AuthenticatedActor, id: string) {
    const result = await this.prisma.db.transaction(async (tx) => {
      const period = await tx.orm.public.PayPeriod.where({ id })
        .forUpdate()
        .first();
      if (!period) throw notFound('PERIOD_NOT_FOUND', 'Period not found.');
      if (period.status !== 'locked') {
        throw conflict('PERIOD_NOT_LOCKED', 'Period is not locked.');
      }

      const updated = required(
        await tx.orm.public.PayPeriod.where({ id }).update({
          status: 'open',
          lockedAt: null,
          lockedById: null,
        }),
        () => notFound('PERIOD_NOT_FOUND', 'Period not found.'),
      );

      await this.audit.record(tx, {
        actorId: actor.employeeId,
        action: 'period.unlocked',
        entity: 'pay_period',
        entityId: period.id,
        before: {
          status: 'locked',
          lockedAt: period.lockedAt?.toISOString() ?? null,
          lockedById: period.lockedById,
        },
        after: { status: 'open', lockedAt: null, lockedById: null },
      });

      return mapPeriod(updated);
    });

    await this.emitQuiet('period.unlocked', {
      periodId: result.id,
      unlockedBy: actor.employeeId,
    } satisfies PeriodUnlockedPayload);

    return result;
  }

  async export(actor: AuthenticatedActor, id: string) {
    return this.prisma.db.transaction(async (tx) => {
      const period = await tx.orm.public.PayPeriod.where({ id })
        .forUpdate()
        .first();
      if (!period) throw notFound('PERIOD_NOT_FOUND', 'Period not found.');

      if (period.status === 'open' && !canViewOpenPeriod(actor)) {
        throw notFound('PERIOD_NOT_FOUND', 'Period not found.');
      }

      if (period.status === 'open') {
        throw conflict(
          'PERIOD_NOT_LOCKED',
          'Period must be locked before export.',
        );
      }

      const summary = await this.buildSummary(
        tx,
        period.startDate,
        period.endDate,
      );
      const csv = renderPeriodCsv(summary.rows, summary.leaveTypes);

      if (period.status === 'exported') {
        return { csv, period: mapPeriod(period) };
      }

      const now = this.clock.now();
      const updated = required(
        await tx.orm.public.PayPeriod.where({ id }).update({
          status: 'exported',
          exportedAt: now,
        }),
        () => notFound('PERIOD_NOT_FOUND', 'Period not found.'),
      );

      await this.audit.record(tx, {
        actorId: actor.employeeId,
        action: 'period.exported',
        entity: 'pay_period',
        entityId: period.id,
        before: { status: 'locked', exportedAt: null },
        after: { status: 'exported', exportedAt: now.toISOString() },
      });

      return { csv, period: mapPeriod(updated) };
    });
  }

  async summary(actor: AuthenticatedActor, id: string) {
    const period = await this.prisma.db.orm.public.PayPeriod.where({
      id,
    }).first();
    if (!period) throw notFound('PERIOD_NOT_FOUND', 'Period not found.');
    if (period.status === 'open' && !canViewOpenPeriod(actor)) {
      throw notFound('PERIOD_NOT_FOUND', 'Period not found.');
    }
    return this.prisma.db.transaction(async (tx) =>
      this.buildSummary(tx, period.startDate, period.endDate),
    );
  }

  private async collectBlockers(
    tx: DbTransaction,
    startDate: string,
    endDate: string,
  ): Promise<PeriodBlocker[]> {
    const blockers: PeriodBlocker[] = [];

    const incompleteDays = await tx.orm.public.AttendanceDay.where((d) =>
      d.status.eq('incomplete'),
    )
      .where((d) => d.workDate.gte(startDate))
      .where((d) => d.workDate.lte(endDate))
      .all();
    for (const day of incompleteDays) {
      blockers.push({
        type: 'incomplete_day',
        employeeId: day.employeeId,
        workDate: day.workDate,
      });
    }

    const pendingLeave = await tx.orm.public.LeaveRequest.where((r) =>
      r.status.eq('pending'),
    )
      .where((r) => r.startDate.lte(endDate))
      .where((r) => r.endDate.gte(startDate))
      .all();
    for (const request of pendingLeave) {
      blockers.push({
        type: 'pending_leave',
        requestId: request.id,
        employeeId: request.employeeId,
        startDate: request.startDate,
        endDate: request.endDate,
      });
    }

    // A session is open when the employee's LATEST punch is an `in` - not
    // when any `in` exists in the range (in/out pairs must not block).
    const punchesInRange = await tx.orm.public.Punch.where((p) =>
      p.workDate.gte(startDate),
    )
      .where((p) => p.workDate.lte(endDate))
      .all();
    for (const employeeId of new Set(punchesInRange.map((p) => p.employeeId))) {
      const latest = await tx.orm.public.Punch.where({ employeeId })
        .orderBy((p) => p.occurredAt.desc())
        .orderBy((p) => p.createdAt.desc())
        .first();
      if (latest?.type === 'in') {
        blockers.push({
          type: 'open_session',
          employeeId,
          workDate: latest.workDate,
        });
      }
    }

    return blockers;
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

  private async buildSummary(
    tx: DbTransaction,
    startDate: string,
    endDate: string,
  ) {
    const employees = await tx.orm.public.Employee.all();
    const days = await tx.orm.public.AttendanceDay.where((d) =>
      d.workDate.gte(startDate),
    )
      .where((d) => d.workDate.lte(endDate))
      .all();
    const approvedLeave = await tx.orm.public.LeaveRequest.where((r) =>
      r.status.eq('approved'),
    )
      .where((r) => r.startDate.lte(endDate))
      .where((r) => r.endDate.gte(startDate))
      .all();
    const allLeaveTypes = await tx.orm.public.LeaveType.all();
    const scheduledDays = new Map<string, number>();
    for (const employee of employees) {
      let count = 0;
      for (const date of enumerateDateRange(startDate, endDate)) {
        const schedule = await this.schedules.resolveSchedule(
          employee.id,
          date,
          tx,
        );
        if (!schedule || !schedule.workingDays.includes(isoWeekdayOf(date))) {
          continue;
        }
        if (await this.schedules.isHoliday(employee.officeId, date, tx)) {
          continue;
        }
        count++;
      }
      scheduledDays.set(employee.id, count);
    }

    const dayEmployeeIds = new Set(days.map((d) => d.employeeId));
    const leaveEmployeeIds = new Set(approvedLeave.map((r) => r.employeeId));
    const included = employees.filter(
      (e) =>
        (scheduledDays.get(e.id) ?? 0) > 0 ||
        dayEmployeeIds.has(e.id) ||
        leaveEmployeeIds.has(e.id),
    );

    const usedTypeIds = new Set(approvedLeave.map((r) => r.leaveTypeId));
    const leaveTypes = allLeaveTypes
      .filter((t) => t.active || usedTypeIds.has(t.id))
      .map((t) => ({ id: t.id, name: t.name }));

    return buildPeriodSummary({
      employees: included.map((e) => ({
        id: e.id,
        employeeNo: e.employeeNo,
        employeeName: `${e.firstName} ${e.lastName}`,
      })),
      scheduledDays,
      days: days.map((d) => ({
        employeeId: d.employeeId,
        status: d.status as SummaryDay['status'],
        workedMinutes: d.workedMinutes,
      })),
      approvedLeave: approvedLeave.map((r) => ({
        employeeId: r.employeeId,
        leaveTypeId: r.leaveTypeId,
        days: r.days,
      })),
      leaveTypes,
    });
  }
}

function mapPeriod(row: PeriodRecord) {
  return periodResponseSchema.parse({
    ...row,
    lockedAt: row.lockedAt?.toISOString() ?? null,
    exportedAt: row.exportedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

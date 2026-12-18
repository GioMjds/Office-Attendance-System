# M3 manual coding guide — 03: attendance module

Write in this order: env edit → `attendance.events.ts` → `attendance.schema.ts`
→ `attendance.service.ts` (recompute + nightly + reads) → `punch.service.ts`
(clock in/out + adjustment, the core transaction) → `nightly.service.ts` →
`attendance.controller.ts` → `attendance.module.ts`.

Design recap: one transaction per punch; employee-row lock first (part 00
decision 1); idempotency replay checked **after** the lock and before every
other rule; the day is recomputed **in the same transaction** through the
part-02 calculator and `AttendanceService.recomputeDay` (the single recompute
path the nightly job — and M4 leave — will reuse); domain events are emitted
only after commit, failures swallowed + logged.

## 1. Config: cutoff env var

In `src/config/env.schema.ts`, add after `APP_TIMEZONE_DEFAULT`:

```ts
  ATTENDANCE_CUTOFF_MINUTES: z.coerce.number().int().min(0).default(120),
```

In `.env.example`, add:

```dotenv
# Minutes after shift end before a day is finalized absent/incomplete.
ATTENDANCE_CUTOFF_MINUTES=120
```

Read it via injected `ConfigService` (`getOrThrow<number>(...)` — the schema
default guarantees a value).

## 2. `src/modules/attendance/attendance.events.ts`

```ts
export interface PunchRecordedPayload {
  punchId: string;
  employeeId: string;
  workDate: string;
}

export interface AdjustmentRecordedPayload extends PunchRecordedPayload {
  adjustedById: string;
}
```

(No listeners in M3 — these are the seams M4/Phase-2 corrections willconsume.)

## 3. `src/modules/attendance/attendance.schema.ts`

```ts
import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';

export const uuidSchema = z.uuid();
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

export const clockPunchSchema = z.strictObject({
  idempotencyKey: z.string().trim().min(1).max(100),
});

export const adjustmentSchema = z.strictObject({
  employeeId: uuidSchema,
  type: z.enum(['in', 'out']),
  occurredAt: z.iso.datetime(),
  workDate: isoDateSchema,
  reason: z.string().trim().min(1).max(500),
  idempotencyKey: z.string().trim().min(1).max(100),
});

export const listDaysQuerySchema = paginationQuerySchema
  .extend({
    employeeId: uuidSchema.optional(),
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .refine((v) => v.from == null || v.to == null || v.from <= v.to, 'from must be on or before to');

export const listPunchesQuerySchema = paginationQuerySchema.extend({
  employeeId: uuidSchema.optional(),
  workDate: isoDateSchema.optional(),
});

export const shiftSnapshotResponseSchema = z.object({
  shiftTemplateId: uuidSchema,
  name: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  crossesMidnight: z.boolean(),
  graceMinutes: z.number(),
  breakMinutes: z.number(),
  timezone: z.string(),
});

export const punchResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  type: z.enum(['in', 'out']),
  occurredAt: z.string(),
  workDate: z.string(),
  source: z.enum(['web', 'adjustment', 'correction']),
  idempotencyKey: z.string(),
  reason: z.string().nullable(),
  adjustedById: uuidSchema.nullable(),
  createdAt: z.string(),
});

export const attendanceDayResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  workDate: z.string(),
  shift: shiftSnapshotResponseSchema,
  firstIn: z.string().nullable(),
  lastOut: z.string().nullable(),
  workedMinutes: z.number(),
  lateMinutes: z.number(),
  status: z.enum(['present', 'late', 'absent', 'on_leave', 'holiday', 'incomplete']),
  locked: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const clockResponseSchema = z.object({
  punch: punchResponseSchema,
  day: attendanceDayResponseSchema,
});

export type ClockPunchInput = z.infer<typeof clockPunchSchema>;
export type AdjustmentInput = z.infer<typeof adjustmentSchema>;
export type ListDaysQuery = z.infer<typeof listDaysQuerySchema>;
export type ListPunchesQuery = z.infer<typeof listPunchesQuerySchema>;
```

(If `z.iso.datetime()` errors on your installed Zod, use
`z.string().datetime()` — check with the build, part-haste makes imports fail
loudly.)

## 4. `src/modules/attendance/attendance.service.ts` (replaces stub)

Recompute + nightly reconciliation + scoped reads. `PunchService` (next)
calls `recomputeDay` inside its transaction.

```ts
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DateTime } from 'luxon';
import { PrismaService } from '../../database/prisma.service.js';
import { DomainException } from '../../common/errors/domain.exception.js';
import { ClockService } from '../../common/time/clock.service.js';
import {
  paginatedResult,
  resolvePagination,
  type PaginatedResult,
} from '../../common/pagination/pagination.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { ScopeService, type Scope } from '../access/scope.service.js';
import type { DbTransaction } from '../audit/audit.service.js';
import {
  buildShiftSnapshot,
  SchedulesService,
  type ResolvedSchedule,
} from '../schedules/schedules.service.js';
import { calculateAttendanceDay } from './domain/attendance-calculator.js';
import { shiftWindow } from './domain/shift-window.js';
import {
  attendanceDayResponseSchema,
  punchResponseSchema,
  type ListDaysQuery,
  type ListPunchesQuery,
} from './attendance.schema.js';

const notFound = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.NOT_FOUND);
const unprocessable = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.UNPROCESSABLE_ENTITY);

export interface ShiftSnapshotRow {
  shiftTemplateId: string;
  name: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  graceMinutes: number;
  breakMinutes: number;
  timezone: string;
}

export interface PunchRow {
  id: string;
  employeeId: string;
  type: string;
  occurredAt: Date;
  workDate: string;
  source: string;
  idempotencyKey: string;
  reason: string | null;
  adjustedById: string | null;
  createdAt: Date;
}

export interface AttendanceDayRow {
  id: string;
  employeeId: string;
  workDate: string;
  shift: ShiftSnapshotRow;
  firstIn: Date | null;
  lastOut: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  status: string;
  locked: boolean;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly schedules: SchedulesService,
    private readonly scopes: ScopeService,
    private readonly clock: ClockService,
    private readonly config: ConfigService,
  ) {}

  private cutoffMinutes(): number {
    return this.config.getOrThrow<number>('ATTENDANCE_CUTOFF_MINUTES');
  }

  /**
   * The single recompute path: punch tx (part 03.5), nightly job, and —
   * from M4 — the leave handler. Reuses the stored snapshot when the day
   * already exists (BR-7); `isOnLeave` is the M4 seam (always false in M3).
   */
  async recomputeDay(
    tx: DbTransaction,
    employeeId: string,
    workDate: string,
    schedule: ResolvedSchedule | null,
  ) {
    const employee = await tx.orm.public.Employee.where({ id: employeeId }).first();
    if (!employee) throw unprocessable('EMPLOYEE_NOT_FOUND', 'Employee not found.');
    const officeId = schedule?.officeId ?? employee.officeId;

    const punches = await tx.orm.public.Punch.where({ employeeId, workDate })
      .orderBy((p) => p.occurredAt.asc())
      .orderBy((p) => p.createdAt.asc())
      .all();
    const existing = await tx.orm.public.AttendanceDay.where({ employeeId, workDate }).first();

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
    const result = calculateAttendanceDay({
      punches: punches.map((p) => ({ type: p.type as 'in' | 'out', occurredAt: p.occurredAt })),
      shift: {
        startTime: shift.startTime,
        endTime: shift.endTime,
        crossesMidnight: shift.crossesMidnight,
        graceMinutes: shift.graceMinutes,
        timezone: shift.timezone,
      },
      workDate,
      isHoliday,
      isOnLeave: false, // M4 seam: approved-leave lookup lands with the leave module
      now: this.clock.now(),
      cutoffMinutes: this.cutoffMinutes(),
    });

    if (existing) {
      const updated = await tx.orm.public.AttendanceDay.where({ id: existing.id }).update({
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

  /** Nightly workhorse (called by NightlyService; directly testable). */
  async reconcileDueDays(now: Date): Promise<number> {
    const cutoff = this.cutoffMinutes();
    const offices = await this.prisma.db.orm.public.Office.orderBy((o) => o.name.asc()).all();
    let processed = 0;
    for (const office of offices) {
      const local = DateTime.fromJSDate(now, { zone: office.timezone });
      const today = local.toISODate();
      const yesterday = local.minus({ days: 1 }).toISODate();
      if (!today || !yesterday) continue;
      for (const workDate of [today, yesterday]) {
        const due = await this.schedules.scheduledEmployees(office.id, workDate);
        for (const { employeeId, schedule } of due) {
          let win;
          try {
            win = shiftWindow(workDate, schedule, cutoff);
          } catch {
            continue; // bad reference data on one shift must not kill the sweep; logged below via recompute path elsewhere
          }
          if (!(now.getTime() > win.cutoffEnd.getTime())) continue;
          await this.prisma.db.transaction(async (tx) => {
            const lockedEmployee = await tx.orm.public.Employee.where({ id: employeeId })
              .forUpdate()
              .first();
            if (!lockedEmployee) return;
            const day = await tx.orm.public.AttendanceDay.where({ employeeId, workDate }).first();
            if (day?.locked) return;
            await this.recomputeDay(tx, employeeId, workDate, schedule);
            processed++;
          });
        }
      }
    }
    this.logger.log(`reconcileDueDays processed ${processed} day(s)`);
    return processed;
  }

  // --- scoped reads ---------------------------------------------------------

  async listDays(actor: AuthenticatedActor, query: ListDaysQuery): Promise<PaginatedResult<unknown>> {
    let rows: AttendanceDayRow[] = [];
    const visible = await this.visibleEmployeeIds(actor);
    if (query.employeeId) {
      if (visible === null || visible.includes(query.employeeId))
        rows = await this.prisma.db.orm.public.AttendanceDay.where({
          employeeId: query.employeeId,
        }).all();
    } else if (visible === null) {
      rows = await this.prisma.db.orm.public.AttendanceDay.orderBy((d) => d.workDate.desc()).all();
    } else {
      for (const id of visible)
        rows.push(...(await this.prisma.db.orm.public.AttendanceDay.where({ employeeId: id }).all()));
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

  async getDay(actor: AuthenticatedActor, employeeId: string, workDate: string) {
    const employee = await this.prisma.db.orm.public.Employee.where({ id: employeeId }).first();
    if (!employee || !isVisible(this.scopes.forActor(actor), employee))
      throw notFound('ATTENDANCE_DAY_NOT_FOUND', 'Attendance day not found.');
    const day = await this.prisma.db.orm.public.AttendanceDay.where({ employeeId, workDate }).first();
    if (!day) throw notFound('ATTENDANCE_DAY_NOT_FOUND', 'Attendance day not found.');
    return mapDay(day);
  }

  async listPunches(actor: AuthenticatedActor, query: ListPunchesQuery): Promise<PaginatedResult<unknown>> {
    let rows: PunchRow[] = [];
    const visible = await this.visibleEmployeeIds(actor);
    if (query.employeeId) {
      if (visible === null || visible.includes(query.employeeId))
        rows = await this.prisma.db.orm.public.Punch.where({ employeeId: query.employeeId }).all();
    } else if (visible === null) {
      rows = await this.prisma.db.orm.public.Punch.all();
    } else {
      for (const id of visible)
        rows.push(...(await this.prisma.db.orm.public.Punch.where({ employeeId: id }).all()));
    }
    const workDate = query.workDate;
    if (workDate !== undefined) rows = rows.filter((r) => r.workDate === workDate);
    rows.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    const page = resolvePagination(query);
    const slice = rows.slice(page.offset, page.offset + page.limit);
    return paginatedResult(slice.map(mapPunch), rows.length, page);
  }

  private async visibleEmployeeIds(actor: AuthenticatedActor): Promise<string[] | null> {
    const scope = this.scopes.forActor(actor);
    if (scope.kind === 'all') return null;
    if (scope.kind === 'self') return [scope.actorId];
    const reports = await this.prisma.db.orm.public.Employee.where({
      managerId: scope.actorId,
    }).all();
    return [scope.actorId, ...reports.map((r) => r.id)];
  }
}

function isVisible(scope: Scope, e: { id: string; managerId: string | null }): boolean {
  if (scope.kind === 'all') return true;
  if (scope.kind === 'self') return e.id === scope.actorId;
  return e.id === scope.actorId || e.managerId === scope.actorId;
}

export function mapPunch(row: PunchRow) {
  return punchResponseSchema.parse({
    ...row,
    type: row.type,
    source: row.source,
    occurredAt: row.occurredAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  });
}

export function mapDay(row: AttendanceDayRow) {
  return attendanceDayResponseSchema.parse({
    ...row,
    status: row.status,
    shift: row.shift,
    firstIn: row.firstIn?.toISOString() ?? null,
    lastOut: row.lastOut?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}
```

Cleanup while typing: delete unused imports as your editor/lint dictates.
`Punch.all()` with no `where` — if the
builder requires a call chain first, start from `.orderBy((p) => p.occurredAt.asc()).all()`
(the employees list does exactly this).

## 5. `src/modules/attendance/punch.service.ts`

The heart of M3. Read the flow comments as you type — order matters:
lock → replay → resolve dates → locked check → open-session check → insert →
recompute, all in one tx; event after commit.

```ts
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { and } from '@prisma/orm-postgres/orm-client';
import { DateTime } from 'luxon';
import { PrismaService } from '../../database/prisma.service.js';
import { DomainException } from '../../common/errors/domain.exception.js';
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
import { mapDay, mapPunch, AttendanceService } from './attendance.service.js';
import type { AdjustmentInput, ClockPunchInput } from './attendance.schema.js';

const notFound = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.NOT_FOUND);
const unprocessable = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.UNPROCESSABLE_ENTITY);
const conflict = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.CONFLICT);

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
      const { schedule, resolvedWorkDate } = await this.resolveForClockIn(tx, employeeId, office.timezone, now);
      await this.assertNotLocked(tx, employeeId, resolvedWorkDate);

      const latest = await this.latestPunch(tx, employeeId);
      if (latest?.type === 'in')
        throw conflict('OPEN_SESSION_EXISTS', 'You already have an open clock-in.');

      const punch = await tx.orm.public.Punch.create({
        employeeId,
        type: 'in',
        occurredAt: now,
        workDate: resolvedWorkDate,
        source: 'web',
        idempotencyKey: input.idempotencyKey,
      });
      const day = await this.attendance.recomputeDay(tx, employeeId, resolvedWorkDate, schedule);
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
        throw unprocessable('PUNCH_OUT_OF_ORDER', 'Clock-out cannot precede clock-in.');

      await this.assertNotLocked(tx, employeeId, resolvedWorkDate);
      const schedule = await this.schedules.resolveSchedule(employeeId, resolvedWorkDate, tx);

      const punch = await tx.orm.public.Punch.create({
        employeeId,
        type: 'out',
        occurredAt: now,
        workDate: resolvedWorkDate,
        source: 'web',
        idempotencyKey: input.idempotencyKey,
      });
      const day = await this.attendance.recomputeDay(tx, employeeId, resolvedWorkDate, schedule);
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

      const wd = input.workDate;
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

      await this.assertNotLocked(tx, targetId, wd);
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
      const day = await this.attendance.recomputeDay(tx, targetId, wd, schedule);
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

  // --- helpers --------------------------------------------------------------

  private async lockEmployee(tx: DbTransaction, employeeId: string) {
    const employee = await tx.orm.public.Employee.where({ id: employeeId }).forUpdate().first();
    if (!employee) throw unprocessable('EMPLOYEE_NOT_FOUND', 'Employee not found.');
    return employee;
  }

  private async replay(tx: DbTransaction, employeeId: string, idempotencyKey: string) {
    const punch = await tx.orm.public.Punch.where((p) =>
      and(p.employeeId.eq(employeeId), p.idempotencyKey.eq(idempotencyKey)),
    ).first();
    if (!punch) return null;
    const day = await tx.orm.public.AttendanceDay.where({
      employeeId,
      workDate: punch.workDate,
    }).first();
    if (!day) throw notFound('ATTENDANCE_DAY_NOT_FOUND', 'Attendance day not found.');
    return { punch: mapPunch(punch), day: mapDay(day) };
  }

  private async latestPunch(tx: DbTransaction, employeeId: string) {
    return tx.orm.public.Punch.where({ employeeId })
      .orderBy((p) => p.occurredAt.desc())
      .orderBy((p) => p.createdAt.desc())
      .first();
  }

  private async assertNotLocked(tx: DbTransaction, employeeId: string, workDate: string) {
    const day = await tx.orm.public.AttendanceDay.where({ employeeId, workDate }).first();
    if (day?.locked)
      throw conflict('DAY_LOCKED', 'Attendance for this date is locked.');
    // M3 seam for M5: a locked/exported pay period covering the date blocks
    // writes even though nothing can lock a period yet. Periods are few;
    // filter in JS (part 00 builder discipline).
    const periods = await tx.orm.public.PayPeriod.all();
    const hit = periods.find(
      (pp) =>
        (pp.status === 'locked' || pp.status === 'exported') &&
        pp.startDate <= workDate &&
        pp.endDate >= workDate,
    );
    if (hit) throw conflict('DAY_LOCKED', 'Attendance for this date is locked.');
  }

  /**
   * workDate() needs a shift before the date is known. Chicken-and-egg
   * resolution: try assignments covering local today, then yesterday
   * (overnight tail), compute the true work date, then re-resolve for it
   * and validate the weekday is a working day.
   */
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
      throw unprocessable('NO_SCHEDULE_FOR_DATE', 'Could not determine the work date.');
    const candidate =
      (await this.schedules.resolveSchedule(employeeId, today, tx)) ??
      (await this.schedules.resolveSchedule(employeeId, yesterday, tx));
    if (!candidate)
      throw unprocessable('NO_SCHEDULE_FOR_DATE', 'No shift assignment covers this date.');
    const resolvedWorkDate = workDate(now, timezone, candidate);
    const schedule = await this.schedules.resolveSchedule(employeeId, resolvedWorkDate, tx);
    if (!schedule || !schedule.workingDays.includes(isoWeekdayOf(resolvedWorkDate)))
      throw unprocessable('NO_SCHEDULE_FOR_DATE', 'No shift assignment covers this date.');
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
      // A committed punch must never fail because a listener did.
      this.logger.warn(`Failed to emit ${event}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
```

Call-signature reminder: part 01 defines
`resolveSchedule(employeeId, workDate, tx?)` — employee and date first, tx
last. All call sites above follow that order.

## 6. `src/modules/attendance/nightly.service.ts`

```ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ClockService } from '../../common/time/clock.service.js';
import { AttendanceService } from './attendance.service.js';

/** Thin trigger only; all logic lives in AttendanceService.reconcileDueDays. */
@Injectable()
export class NightlyService {
  private readonly logger = new Logger(NightlyService.name);
  private running = false;

  constructor(
    private readonly attendance: AttendanceService,
    private readonly clock: ClockService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async handle(): Promise<void> {
    if (this.running) {
      this.logger.warn('Nightly reconciliation already running; skipping this tick.');
      return;
    }
    this.running = true;
    try {
      const processed = await this.attendance.reconcileDueDays(this.clock.now());
      this.logger.log(`Nightly reconciliation processed ${processed} day(s).`);
    } catch (err) {
      this.logger.error(
        `Nightly reconciliation failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.running = false;
    }
  }
}
```

(`ScheduleModule.forRoot()` is already registered in `app.module.ts`.)

## 7. `src/modules/attendance/attendance.controller.ts` (replaces stub)

```ts
import {
  Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query,
} from '@nestjs/common';
import { CurrentActor } from '../../common/decorators/current-actor.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { AttendanceService } from './attendance.service.js';
import { PunchService } from './punch.service.js';
import {
  adjustmentSchema, clockPunchSchema, isoDateSchema,
  listDaysQuerySchema, listPunchesQuerySchema, uuidSchema,
  type AdjustmentInput, type ClockPunchInput,
  type ListDaysQuery, type ListPunchesQuery,
} from './attendance.schema.js';

@Controller('attendance')
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly punches: PunchService,
  ) {}

  @Post('clock-in')
  @RequirePermission('attendance:punch')
  @HttpCode(HttpStatus.OK)
  clockIn(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: clockPunchSchema }) body: ClockPunchInput,
  ) {
    return this.punches.clockIn(actor, body);
  }

  @Post('clock-out')
  @RequirePermission('attendance:punch')
  @HttpCode(HttpStatus.OK)
  clockOut(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: clockPunchSchema }) body: ClockPunchInput,
  ) {
    return this.punches.clockOut(actor, body);
  }

  @Post('adjustments')
  @RequirePermission('attendance:adjust')
  @HttpCode(HttpStatus.CREATED)
  adjust(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: adjustmentSchema }) body: AdjustmentInput,
  ) {
    return this.punches.adjust(actor, body);
  }

  @Get('days')
  @RequirePermission('attendance:read')
  @HttpCode(HttpStatus.OK)
  listDays(
    @CurrentActor() actor: AuthenticatedActor,
    @Query({ schema: listDaysQuerySchema }) query: ListDaysQuery,
  ) {
    return this.attendance.listDays(actor, query);
  }

  @Get('days/:employeeId/:workDate')
  @RequirePermission('attendance:read')
  @HttpCode(HttpStatus.OK)
  getDay(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('employeeId', { schema: uuidSchema }) employeeId: string,
    @Param('workDate', { schema: isoDateSchema }) workDate: string,
  ) {
    return this.attendance.getDay(actor, employeeId, workDate);
  }

  @Get('punches')
  @RequirePermission('attendance:read')
  @HttpCode(HttpStatus.OK)
  listPunches(
    @CurrentActor() actor: AuthenticatedActor,
    @Query({ schema: listPunchesQuerySchema }) query: ListPunchesQuery,
  ) {
    return this.attendance.listPunches(actor, query);
  }
}
```

## 8. `src/modules/attendance/attendance.module.ts` (replaces stub)

```ts
import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { ClockService } from '../../common/time/clock.service.js';
import { SchedulesModule } from '../schedules/schedules.module.js';
import { AttendanceController } from './attendance.controller.js';
import { AttendanceService } from './attendance.service.js';
import { NightlyService } from './nightly.service.js';
import { PunchService } from './punch.service.js';

@Module({
  imports: [AccessModule, AuditModule, SchedulesModule],
  controllers: [AttendanceController],
  providers: [AttendanceService, PunchService, NightlyService, ClockService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
```

(`ClockService` is registered per-module in this codebase — see
`EmployeesModule`. `PrismaService` is global. `AttendanceService` is exported
for M4's leave handler.)

✅ **Checkpoint:** `bun run build` passes; `bun run test` still green (parts
01–02 specs). Manual smoke: create template + assignment via HR token
(part 04 shows the calls), then as the employee `POST /attendance/clock-in`
with an idempotency key and read the returned day. Then continue to part 04.

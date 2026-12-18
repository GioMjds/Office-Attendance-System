# M3 manual coding guide — 01: schedules module

Write these six files in order: `domain/range-overlap.ts` (+ spec),
`schedules.schema.ts`, `schedules.utils.ts`, `schedules.service.ts`,
`schedules.controller.ts`, `schedules.module.ts` (replaces the stub).
Separation of concerns: pure helpers (weekday, snapshot, time consistency,
row mappers) live in `schedules.utils.ts` — module-local only — while
cross-module primitives are shared, never redeclared: error factories
(`notFound`/`unprocessable`/`conflictOr`/`required`) from
`common/errors/domain.exception.js` and edge schemas (`uuidSchema`,
`isoDateSchema`, `nameSchema`, `nonEmptyPatch`) from `common/schemas/`.
The service keeps only Prisma-bound orchestration. All routes require
`schedules:manage` (HR). No contract change — the DB already enforces name
uniqueness, working-day validity, time consistency, and one-open-assignment;
your service adds the full no-overlap rule (the DB index alone does not catch
closed-vs-open overlaps, hence the per-employee lock + JS check below).

## 1. `src/modules/schedules/domain/range-overlap.ts`

```ts
export interface DateRange {
  readonly effectiveFrom: string; // yyyy-MM-dd
  readonly effectiveTo: string | null; // null = open-ended
}

const OPEN_END = '9999-12-31';

/** Inclusive overlap; ISO dates compare correctly as strings. */
export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  const aTo = a.effectiveTo ?? OPEN_END;
  const bTo = b.effectiveTo ?? OPEN_END;
  return a.effectiveFrom <= bTo && b.effectiveFrom <= aTo;
}
```

`range-overlap.spec.ts` beside it:

```ts
import { rangesOverlap } from './range-overlap.js';

describe('rangesOverlap', () => {
  const r = (effectiveFrom: string, effectiveTo: string | null) => ({
    effectiveFrom,
    effectiveTo,
  });

  it('adjacent ranges do not overlap (one ends Jan 10, other starts Jan 11)', () => {
    expect(rangesOverlap(r('2026-01-01', '2026-01-10'), r('2026-01-11', null))).toBe(false);
  });

  it('sharing the boundary day overlaps', () => {
    expect(rangesOverlap(r('2026-01-01', '2026-01-10'), r('2026-01-10', null))).toBe(true);
  });

  it('open-ended vs closed inside it overlaps', () => {
    expect(rangesOverlap(r('2026-01-05', null), r('2026-01-01', '2026-01-31'))).toBe(true);
  });

  it('fully disjoint ranges do not overlap', () => {
    expect(rangesOverlap(r('2026-01-01', '2026-01-31'), r('2026-02-01', '2026-02-28'))).toBe(false);
  });
});
```

✅ Checkpoint: `bunx vitest run src/modules/schedules/domain/range-overlap.spec.ts`

## 2. `src/modules/schedules/schedules.schema.ts`

```ts
import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';
import { isoDateSchema } from '../../common/schemas/iso-date.schema.js';
import { nameSchema } from '../../common/schemas/name.schema.js';
import { nonEmptyPatch } from '../../common/schemas/non-empty-patch.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';

const hhmmSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm (24-hour)');

const workingDaysSchema = z
  .array(z.number().int().min(1).max(7))
  .min(1)
  .refine((v) => new Set(v).size === v.length, 'Duplicate working days');

export const createShiftTemplateSchema = z.strictObject({
  name: nameSchema,
  startTime: hhmmSchema,
  endTime: hhmmSchema,
  crossesMidnight: z.boolean().default(false),
  graceMinutes: z.number().int().min(0).default(0),
  breakMinutes: z.number().int().min(0).default(0),
  workingDays: workingDaysSchema,
  active: z.boolean().default(true),
});

export const updateShiftTemplateSchema = createShiftTemplateSchema
  .partial()
  .refine(nonEmptyPatch('Nothing to update'));

export const createAssignmentSchema = z
  .strictObject({
    employeeId: uuidSchema,
    shiftTemplateId: uuidSchema,
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.nullable().optional(),
  })
  .refine(
    (v) =>
      v.effectiveTo == null || v.effectiveTo >= v.effectiveFrom,
    'effectiveTo must be on or after effectiveFrom',
  );

export const updateAssignmentSchema = z
  .strictObject({
    shiftTemplateId: uuidSchema.optional(),
    effectiveFrom: isoDateSchema.optional(),
    effectiveTo: isoDateSchema.nullable().optional(),
  })
  .refine(nonEmptyPatch('Nothing to update'))
  .refine(
    (v) =>
      v.effectiveFrom == null ||
      v.effectiveTo == null ||
      v.effectiveTo >= v.effectiveFrom,
    'effectiveTo must be on or after effectiveFrom',
  );

export const createHolidaySchema = z.strictObject({
  officeId: uuidSchema,
  date: isoDateSchema,
  name: nameSchema,
});

export const updateHolidaySchema = createHolidaySchema
  .omit({ officeId: true })
  .partial()
  .refine(nonEmptyPatch('Nothing to update'));

export const listShiftTemplatesQuerySchema = paginationQuerySchema;
export const listAssignmentsQuerySchema = paginationQuerySchema.extend({
  employeeId: uuidSchema.optional(),
});
export const listHolidaysQuerySchema = paginationQuerySchema.extend({
  officeId: uuidSchema.optional(),
});

export const shiftTemplateResponseSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  crossesMidnight: z.boolean(),
  graceMinutes: z.number(),
  breakMinutes: z.number(),
  workingDays: z.array(z.number()),
  active: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const assignmentResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  shiftTemplateId: uuidSchema,
  effectiveFrom: z.string(),
  effectiveTo: z.string().nullable(),
  createdAt: z.string(),
});

export const holidayResponseSchema = z.object({
  id: uuidSchema,
  officeId: uuidSchema,
  date: z.string(),
  name: z.string(),
  createdAt: z.string(),
});

export type CreateShiftTemplateInput = z.infer<typeof createShiftTemplateSchema>;
export type UpdateShiftTemplateInput = z.infer<typeof updateShiftTemplateSchema>;
export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;
export type UpdateAssignmentInput = z.infer<typeof updateAssignmentSchema>;
export type CreateHolidayInput = z.infer<typeof createHolidaySchema>;
export type UpdateHolidayInput = z.infer<typeof updateHolidaySchema>;
export type ListAssignmentsQuery = z.infer<typeof listAssignmentsQuerySchema>;
export type ListHolidaysQuery = z.infer<typeof listHolidaysQuerySchema>;
```

## 3a. `src/modules/schedules/schedules.utils.ts` (module-local pure helpers)

Everything pure and schedules-specific lives here — **not** in the service:
the weekday math, the attendance-facing snapshot builder, the shift-time
rule, and the row→response mappers. No Prisma, no DI. (`notFound` /
`unprocessable` / `conflictOr` / `required` are **not** redeclared here —
they come from `common/errors/domain.exception.js`.)

```ts
import { DateTime } from 'luxon';
import { unprocessable } from '../../common/errors/domain.exception.js';
import {
  assignmentResponseSchema,
  holidayResponseSchema,
  shiftTemplateResponseSchema,
} from './schedules.schema.js';

/** ISO weekday for a yyyy-MM-dd date: Mon=1 … Sun=7 (matches workingDays). */
export function isoWeekdayOf(date: string): number {
  return DateTime.fromISO(date).weekday;
}

/** Attendance's view of one employee's shift on one date. */
export interface ResolvedSchedule {
  employeeId: string;
  officeId: string;
  timezone: string;
  shiftTemplateId: string;
  name: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  graceMinutes: number;
  breakMinutes: number;
  workingDays: number[];
}

/** The immutable copy stored on AttendanceDay (BR-7). */
export function buildShiftSnapshot(s: ResolvedSchedule) {
  return {
    shiftTemplateId: s.shiftTemplateId,
    name: s.name,
    startTime: s.startTime,
    endTime: s.endTime,
    crossesMidnight: s.crossesMidnight,
    graceMinutes: s.graceMinutes,
    breakMinutes: s.breakMinutes,
    timezone: s.timezone,
  };
}

export function assertTimesConsistent(startTime: string, endTime: string, crossesMidnight: boolean) {
  const ok = crossesMidnight ? endTime < startTime : endTime > startTime;
  if (!ok)
    throw unprocessable(
      'SHIFT_TIMES_INCONSISTENT',
      crossesMidnight
        ? 'An overnight shift must end before it starts (next day).'
        : 'Shift end must be after start unless it crosses midnight.',
    );
}

export function mapShiftTemplate(row: {
  id: string; name: string; startTime: string; endTime: string;
  crossesMidnight: boolean; graceMinutes: number; breakMinutes: number;
  workingDays: number[]; active: boolean; createdAt: Date; updatedAt: Date;
}) {
  return shiftTemplateResponseSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

export function mapAssignment(row: {
  id: string; employeeId: string; shiftTemplateId: string;
  effectiveFrom: string; effectiveTo: string | null; createdAt: Date;
}) {
  return assignmentResponseSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
  });
}

export function mapHoliday(row: { id: string; officeId: string; date: string; name: string; createdAt: Date }) {
  return holidayResponseSchema.parse({ ...row, createdAt: row.createdAt.toISOString() });
}
```

## 3. `src/modules/schedules/schedules.service.ts` (replaces stub)

```ts
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  conflictOr,
  notFound,
  required,
  unprocessable,
} from '../../common/errors/domain.exception.js';
import {
  paginatedResult,
  resolvePagination,
  type PaginatedResult,
} from '../../common/pagination/pagination.js';
import type { DbTransaction } from '../audit/audit.service.js';
import { rangesOverlap, type DateRange } from './domain/range-overlap.js';
import {
  type CreateAssignmentInput,
  type CreateHolidayInput,
  type CreateShiftTemplateInput,
  type ListAssignmentsQuery,
  type ListHolidaysQuery,
  type UpdateAssignmentInput,
  type UpdateHolidayInput,
  type UpdateShiftTemplateInput,
} from './schedules.schema.js';
import {
  assertTimesConsistent,
  isoWeekdayOf,
  mapAssignment,
  mapHoliday,
  mapShiftTemplate,
  type ResolvedSchedule,
} from './schedules.utils.js';

// Attendance (part 03) imports these from this service — keep the re-export.
export {
  buildShiftSnapshot,
  isoWeekdayOf,
  type ResolvedSchedule,
} from './schedules.utils.js';

@Injectable()
export class SchedulesService {
  constructor(private readonly prisma: PrismaService) {}

  // --- shift templates -------------------------------------------------

  async listShiftTemplates(query: {
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<unknown>> {
    const page = resolvePagination(query);
    const q = this.prisma.db.orm.public.ShiftTemplate;
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((t) => t.name.asc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapShiftTemplate), total.n, page);
  }

  async getShiftTemplate(id: string) {
    return mapShiftTemplate(await this.shiftTemplateOrThrow(id));
  }

  async createShiftTemplate(input: CreateShiftTemplateInput) {
    assertTimesConsistent(input.startTime, input.endTime, input.crossesMidnight);
    try {
      return mapShiftTemplate(
        await this.prisma.db.orm.public.ShiftTemplate.create({
          name: input.name,
          startTime: input.startTime,
          endTime: input.endTime,
          crossesMidnight: input.crossesMidnight,
          graceMinutes: input.graceMinutes,
          breakMinutes: input.breakMinutes,
          workingDays: input.workingDays,
          active: input.active,
        }),
      );
    } catch (err) {
      throw conflictOr(err, 'SHIFT_TEMPLATE_NAME_TAKEN', 'A shift template with this name already exists.');
    }
  }

  async updateShiftTemplate(id: string, input: UpdateShiftTemplateInput) {
    const before = await this.shiftTemplateOrThrow(id);
    const merged = {
      startTime: input.startTime ?? before.startTime,
      endTime: input.endTime ?? before.endTime,
      crossesMidnight: input.crossesMidnight ?? before.crossesMidnight,
    };
    assertTimesConsistent(merged.startTime, merged.endTime, merged.crossesMidnight);
    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) patch['name'] = input.name;
    if (input.startTime !== undefined) patch['startTime'] = input.startTime;
    if (input.endTime !== undefined) patch['endTime'] = input.endTime;
    if (input.crossesMidnight !== undefined) patch['crossesMidnight'] = input.crossesMidnight;
    if (input.graceMinutes !== undefined) patch['graceMinutes'] = input.graceMinutes;
    if (input.breakMinutes !== undefined) patch['breakMinutes'] = input.breakMinutes;
    if (input.workingDays !== undefined) patch['workingDays'] = input.workingDays;
    if (input.active !== undefined) patch['active'] = input.active;
    try {
      const updated = await this.prisma.db.orm.public.ShiftTemplate.where({ id }).update(patch);
      return mapShiftTemplate(
        required(updated, () => notFound('SHIFT_TEMPLATE_NOT_FOUND', 'Shift template not found.')),
      );
    } catch (err) {
      throw conflictOr(err, 'SHIFT_TEMPLATE_NAME_TAKEN', 'A shift template with this name already exists.');
    }
  }

  // --- assignments ------------------------------------------------------

  async listAssignments(query: ListAssignmentsQuery): Promise<PaginatedResult<unknown>> {
    const page = resolvePagination(query);
    let q = this.prisma.db.orm.public.ScheduleAssignment;
    if (query.employeeId) q = q.where({ employeeId: query.employeeId });
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((a) => a.effectiveFrom.desc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapAssignment), total.n, page);
  }

  async getAssignment(id: string) {
    return mapAssignment(await this.assignmentOrThrow(id));
  }

  async createAssignment(input: CreateAssignmentInput) {
    await this.assertEmployeeExists(input.employeeId);
    await this.assertTemplateExists(input.shiftTemplateId);
    const candidate: DateRange = {
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo ?? null,
    };
    try {
      return await this.prisma.db.transaction(async (tx) => {
        await this.lockEmployee(tx, input.employeeId);
        const existing = await tx.orm.public.ScheduleAssignment.where({
          employeeId: input.employeeId,
        }).all();
        if (existing.some((a) => rangesOverlap(candidate, a)))
          throw unprocessable('SCHEDULE_OVERLAP', 'Assignments for this employee overlap.');
        return mapAssignment(
          await tx.orm.public.ScheduleAssignment.create({
            employeeId: input.employeeId,
            shiftTemplateId: input.shiftTemplateId,
            effectiveFrom: input.effectiveFrom,
            effectiveTo: candidate.effectiveTo,
          }),
        );
      });
    } catch (err) {
      throw conflictOr(err, 'SCHEDULE_OVERLAP', 'Assignments for this employee overlap.');
    }
  }

  async updateAssignment(id: string, input: UpdateAssignmentInput) {
    if (input.shiftTemplateId) await this.assertTemplateExists(input.shiftTemplateId);
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const before = await tx.orm.public.ScheduleAssignment.where({ id }).forUpdate().first();
        if (!before)
          throw notFound('SCHEDULE_ASSIGNMENT_NOT_FOUND', 'Schedule assignment not found.');
        const merged: DateRange & { shiftTemplateId: string } = {
          shiftTemplateId: input.shiftTemplateId ?? before.shiftTemplateId,
          effectiveFrom: input.effectiveFrom ?? before.effectiveFrom,
          effectiveTo:
            input.effectiveTo === undefined ? before.effectiveTo : input.effectiveTo,
        };
        if (merged.effectiveTo !== null && merged.effectiveTo < merged.effectiveFrom)
          throw unprocessable('SCHEDULE_RANGE_INVALID', 'effectiveTo must be on or after effectiveFrom.');
        await this.lockEmployee(tx, before.employeeId);
        const others = await tx.orm.public.ScheduleAssignment.where({
          employeeId: before.employeeId,
        }).all();
        if (others.some((a) => a.id !== id && rangesOverlap(merged, a)))
          throw unprocessable('SCHEDULE_OVERLAP', 'Assignments for this employee overlap.');
        const updated = await tx.orm.public.ScheduleAssignment.where({ id }).update({
          shiftTemplateId: merged.shiftTemplateId,
          effectiveFrom: merged.effectiveFrom,
          effectiveTo: merged.effectiveTo,
        });
        return mapAssignment(
          required(updated, () =>
            notFound('SCHEDULE_ASSIGNMENT_NOT_FOUND', 'Schedule assignment not found.'),
          ),
        );
      });
    } catch (err) {
      throw conflictOr(err, 'SCHEDULE_OVERLAP', 'Assignments for this employee overlap.');
    }
  }

  // --- holidays -----------------------------------------------------------

  async listHolidays(query: ListHolidaysQuery): Promise<PaginatedResult<unknown>> {
    const page = resolvePagination(query);
    let q = this.prisma.db.orm.public.Holiday;
    if (query.officeId) q = q.where({ officeId: query.officeId });
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((h) => h.date.asc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapHoliday), total.n, page);
  }

  async createHoliday(input: CreateHolidayInput) {
    await this.assertOfficeExists(input.officeId);
    try {
      return mapHoliday(await this.prisma.db.orm.public.Holiday.create(input));
    } catch (err) {
      throw conflictOr(err, 'HOLIDAY_DATE_TAKEN', 'This office already has a holiday on that date.');
    }
  }

  async updateHoliday(id: string, input: UpdateHolidayInput) {
    await this.holidayOrThrow(id);
    const patch: { date?: string; name?: string } = {};
    if (input.date !== undefined) patch.date = input.date;
    if (input.name !== undefined) patch.name = input.name;
    try {
      const updated = await this.prisma.db.orm.public.Holiday.where({ id }).update(patch);
      return mapHoliday(
        required(updated, () => notFound('HOLIDAY_NOT_FOUND', 'Holiday not found.')),
      );
    } catch (err) {
      throw conflictOr(err, 'HOLIDAY_DATE_TAKEN', 'This office already has a holiday on that date.');
    }
  }

  // --- read API for attendance ---------------------------------------------

  async resolveSchedule(
    employeeId: string,
    workDate: string,
    tx?: DbTransaction,
  ): Promise<ResolvedSchedule | null> {
    const source = tx ?? this.prisma.db;
    const assignments = await source.orm.public.ScheduleAssignment.where({ employeeId }).all();
    const covering = assignments.find(
      (a) =>
        a.effectiveFrom <= workDate &&
        (a.effectiveTo === null || a.effectiveTo >= workDate),
    );
    if (!covering) return null;
    const template = await source.orm.public.ShiftTemplate.where({
      id: covering.shiftTemplateId,
    }).first();
    const employee = await source.orm.public.Employee.where({ id: employeeId }).first();
    if (!template || !employee) return null;
    const office = await source.orm.public.Office.where({ id: employee.officeId }).first();
    if (!office) return null;
    return {
      employeeId,
      officeId: employee.officeId,
      timezone: office.timezone,
      shiftTemplateId: template.id,
      name: template.name,
      startTime: template.startTime,
      endTime: template.endTime,
      crossesMidnight: template.crossesMidnight,
      graceMinutes: template.graceMinutes,
      breakMinutes: template.breakMinutes,
      workingDays: template.workingDays,
    };
  }

  async isHoliday(officeId: string, workDate: string, tx?: DbTransaction): Promise<boolean> {
    const source = tx ?? this.prisma.db;
    const row = await source.orm.public.Holiday.where({ officeId, date: workDate }).first();
    return row !== null;
  }

  async scheduledEmployees(
    officeId: string,
    workDate: string,
  ): Promise<{ employeeId: string; schedule: ResolvedSchedule }[]> {
    const employees = await this.prisma.db.orm.public.Employee.where({
      officeId,
      status: 'active',
    }).all();
    const result: { employeeId: string; schedule: ResolvedSchedule }[] = [];
    for (const e of employees) {
      const schedule = await this.resolveSchedule(e.id, workDate);
      if (schedule && schedule.workingDays.includes(isoWeekdayOf(workDate)))
        result.push({ employeeId: e.id, schedule });
    }
    return result;
  }

  // --- helpers --------------------------------------------------------------

  private async lockEmployee(tx: DbTransaction, employeeId: string) {
    const employee = await tx.orm.public.Employee.where({ id: employeeId }).forUpdate().first();
    if (!employee) throw unprocessable('EMPLOYEE_NOT_FOUND', 'Employee not found.');
    return employee;
  }

  private async shiftTemplateOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.ShiftTemplate.where({ id }).first();
    if (!row) throw notFound('SHIFT_TEMPLATE_NOT_FOUND', 'Shift template not found.');
    return row;
  }

  private async assignmentOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.ScheduleAssignment.where({ id }).first();
    if (!row) throw notFound('SCHEDULE_ASSIGNMENT_NOT_FOUND', 'Schedule assignment not found.');
    return row;
  }

  private async holidayOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.Holiday.where({ id }).first();
    if (!row) throw notFound('HOLIDAY_NOT_FOUND', 'Holiday not found.');
    return row;
  }

  private async assertEmployeeExists(id: string) {
    const row = await this.prisma.db.orm.public.Employee.where({ id }).first();
    if (!row) throw unprocessable('EMPLOYEE_NOT_FOUND', 'Employee not found.');
  }

  private async assertTemplateExists(id: string) {
    const row = await this.prisma.db.orm.public.ShiftTemplate.where({ id }).first();
    if (!row) throw unprocessable('SHIFT_TEMPLATE_NOT_FOUND', 'Shift template not found.');
  }

  private async assertOfficeExists(id: string) {
    const row = await this.prisma.db.orm.public.Office.where({ id }).first();
    if (!row) throw unprocessable('OFFICE_NOT_FOUND', 'Office not found.');
  }
}
```

Notes while typing:

- `update()` patch typing: if TS rejects the `Record<string, unknown>` patch,
  type it as the departments service does (an object with optional known
  fields). Follow the compiler error.
- `source = tx ?? this.prisma.db` — if TS complains the union's `orm` differs,
  split `resolveSchedule` into a tx overload that takes the concrete query
  source you need. Attendance (part 03) only ever passes a tx.
- Row mapper parameter types live in `schedules.utils.ts` and mirror
  `departments.service.ts`. If a generated row type disagrees (e.g.
  `startTime` is a branded string), drop the annotations and let TS infer.

## 4. `src/modules/schedules/schedules.controller.ts` (replaces stub)

```ts
import {
  Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query,
} from '@nestjs/common';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';
import { SchedulesService } from './schedules.service.js';
import {
  createAssignmentSchema, createHolidaySchema, createShiftTemplateSchema,
  listAssignmentsQuerySchema, listHolidaysQuerySchema,
  listShiftTemplatesQuerySchema, updateAssignmentSchema,
  updateHolidaySchema, updateShiftTemplateSchema,
  type CreateAssignmentInput, type CreateHolidayInput, type CreateShiftTemplateInput,
  type ListAssignmentsQuery, type ListHolidaysQuery,
  type UpdateAssignmentInput, type UpdateHolidayInput, type UpdateShiftTemplateInput,
} from './schedules.schema.js';

@Controller('schedules')
export class SchedulesController {
  constructor(private readonly schedules: SchedulesService) {}

  @Get('shift-templates')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  listShiftTemplates(@Query({ schema: listShiftTemplatesQuerySchema }) query: { page?: number; limit?: number }) {
    return this.schedules.listShiftTemplates(query);
  }

  @Get('shift-templates/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  getShiftTemplate(@Param('id', { schema: uuidSchema }) id: string) {
    return this.schedules.getShiftTemplate(id);
  }

  @Post('shift-templates')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.CREATED)
  createShiftTemplate(@Body({ schema: createShiftTemplateSchema }) body: CreateShiftTemplateInput) {
    return this.schedules.createShiftTemplate(body);
  }

  @Patch('shift-templates/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  updateShiftTemplate(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateShiftTemplateSchema }) body: UpdateShiftTemplateInput,
  ) {
    return this.schedules.updateShiftTemplate(id, body);
  }

  @Get('assignments')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  listAssignments(@Query({ schema: listAssignmentsQuerySchema }) query: ListAssignmentsQuery) {
    return this.schedules.listAssignments(query);
  }

  @Get('assignments/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  getAssignment(@Param('id', { schema: uuidSchema }) id: string) {
    return this.schedules.getAssignment(id);
  }

  @Post('assignments')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.CREATED)
  createAssignment(@Body({ schema: createAssignmentSchema }) body: CreateAssignmentInput) {
    return this.schedules.createAssignment(body);
  }

  @Patch('assignments/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  updateAssignment(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateAssignmentSchema }) body: UpdateAssignmentInput,
  ) {
    return this.schedules.updateAssignment(id, body);
  }

  @Get('holidays')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  listHolidays(@Query({ schema: listHolidaysQuerySchema }) query: ListHolidaysQuery) {
    return this.schedules.listHolidays(query);
  }

  @Post('holidays')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.CREATED)
  createHoliday(@Body({ schema: createHolidaySchema }) body: CreateHolidayInput) {
    return this.schedules.createHoliday(body);
  }

  @Patch('holidays/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  updateHoliday(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateHolidaySchema }) body: UpdateHolidayInput,
  ) {
    return this.schedules.updateHoliday(id, body);
  }
}
```

## 5. `src/modules/schedules/schedules.module.ts` (replaces stub)

```ts
import { Module } from '@nestjs/common';
import { SchedulesService } from './schedules.service.js';
import { SchedulesController } from './schedules.controller.js';

@Module({
  controllers: [SchedulesController],
  providers: [SchedulesService],
  exports: [SchedulesService],
})
export class SchedulesModule {}
```

(PrismaService is global; attendance imports this module in part 03 to inject
the exported `SchedulesService`.)

✅ **Checkpoint:** `bun run build` passes. Smoke-test with the dev server +
a token, or just proceed — part 04's `schedules.e2e-spec.ts` covers all of
this properly. Do not move on with a red build.

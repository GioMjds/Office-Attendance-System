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
    assertTimesConsistent(
      input.startTime,
      input.endTime,
      input.crossesMidnight,
    );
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
      throw conflictOr(
        err,
        'SHIFT_TEMPLATE_NAME_TAKEN',
        'A shift template with this name already exists.',
      );
    }
  }

  async updateShiftTemplate(id: string, input: UpdateShiftTemplateInput) {
    const before = await this.shiftTemplateOrThrow(id);
    const merged = {
      startTime: input.startTime ?? before.startTime,
      endTime: input.endTime ?? before.endTime,
      crossesMidnight: input.crossesMidnight ?? before.crossesMidnight,
    };
    assertTimesConsistent(
      merged.startTime,
      merged.endTime,
      merged.crossesMidnight,
    );
    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) patch['name'] = input.name;
    if (input.startTime !== undefined) patch['startTime'] = input.startTime;
    if (input.endTime !== undefined) patch['endTime'] = input.endTime;
    if (input.crossesMidnight !== undefined)
      patch['crossesMidnight'] = input.crossesMidnight;
    if (input.graceMinutes !== undefined)
      patch['graceMinutes'] = input.graceMinutes;
    if (input.breakMinutes !== undefined)
      patch['breakMinutes'] = input.breakMinutes;
    if (input.workingDays !== undefined)
      patch['workingDays'] = input.workingDays;
    if (input.active !== undefined) patch['active'] = input.active;
    try {
      const updated = await this.prisma.db.orm.public.ShiftTemplate.where({
        id,
      }).update(patch);
      return mapShiftTemplate(
        required(updated, () =>
          notFound('SHIFT_TEMPLATE_NOT_FOUND', 'Shift template not found.'),
        ),
      );
    } catch (err) {
      throw conflictOr(
        err,
        'SHIFT_TEMPLATE_NAME_TAKEN',
        'A shift template with this name already exists.',
      );
    }
  }

  // --- assignments ------------------------------------------------------

  async listAssignments(
    query: ListAssignmentsQuery,
  ): Promise<PaginatedResult<unknown>> {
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
          throw unprocessable(
            'SCHEDULE_OVERLAP',
            'Assignments for this employee overlap.',
          );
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
      throw conflictOr(
        err,
        'SCHEDULE_OVERLAP',
        'Assignments for this employee overlap.',
      );
    }
  }

  async updateAssignment(id: string, input: UpdateAssignmentInput) {
    if (input.shiftTemplateId)
      await this.assertTemplateExists(input.shiftTemplateId);
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const before = await tx.orm.public.ScheduleAssignment.where({ id })
          .forUpdate()
          .first();
        if (!before)
          throw notFound(
            'SCHEDULE_ASSIGNMENT_NOT_FOUND',
            'Schedule assignment not found.',
          );
        const merged: DateRange & { shiftTemplateId: string } = {
          shiftTemplateId: input.shiftTemplateId ?? before.shiftTemplateId,
          effectiveFrom: input.effectiveFrom ?? before.effectiveFrom,
          effectiveTo:
            input.effectiveTo === undefined
              ? before.effectiveTo
              : input.effectiveTo,
        };
        if (
          merged.effectiveTo !== null &&
          merged.effectiveTo < merged.effectiveFrom
        )
          throw unprocessable(
            'SCHEDULE_RANGE_INVALID',
            'effectiveTo must be on or after effectiveFrom.',
          );
        await this.lockEmployee(tx, before.employeeId);
        const others = await tx.orm.public.ScheduleAssignment.where({
          employeeId: before.employeeId,
        }).all();
        if (others.some((a) => a.id !== id && rangesOverlap(merged, a)))
          throw unprocessable(
            'SCHEDULE_OVERLAP',
            'Assignments for this employee overlap.',
          );
        const updated = await tx.orm.public.ScheduleAssignment.where({
          id,
        }).update({
          shiftTemplateId: merged.shiftTemplateId,
          effectiveFrom: merged.effectiveFrom,
          effectiveTo: merged.effectiveTo,
        });
        return mapAssignment(
          required(updated, () =>
            notFound(
              'SCHEDULE_ASSIGNMENT_NOT_FOUND',
              'Schedule assignment not found.',
            ),
          ),
        );
      });
    } catch (err) {
      throw conflictOr(
        err,
        'SCHEDULE_OVERLAP',
        'Assignments for this employee overlap.',
      );
    }
  }

  // --- holidays -----------------------------------------------------------

  async listHolidays(
    query: ListHolidaysQuery,
  ): Promise<PaginatedResult<unknown>> {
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
      throw conflictOr(
        err,
        'HOLIDAY_DATE_TAKEN',
        'This office already has a holiday on that date.',
      );
    }
  }

  async updateHoliday(id: string, input: UpdateHolidayInput) {
    await this.holidayOrThrow(id);
    const patch: { date?: string; name?: string } = {};
    if (input.date !== undefined) patch.date = input.date;
    if (input.name !== undefined) patch.name = input.name;
    try {
      const updated = await this.prisma.db.orm.public.Holiday.where({
        id,
      }).update(patch);
      return mapHoliday(
        required(updated, () =>
          notFound('HOLIDAY_NOT_FOUND', 'Holiday not found.'),
        ),
      );
    } catch (err) {
      throw conflictOr(
        err,
        'HOLIDAY_DATE_TAKEN',
        'This office already has a holiday on that date.',
      );
    }
  }


  async resolveSchedule(
    employeeId: string,
    workDate: string,
    tx?: DbTransaction,
  ): Promise<ResolvedSchedule | null> {
    const source = tx ?? this.prisma.db;
    const assignments = await source.orm.public.ScheduleAssignment.where({
      employeeId,
    }).all();
    const covering = assignments.find(
      (a) =>
        a.effectiveFrom <= workDate &&
        (a.effectiveTo === null || a.effectiveTo >= workDate),
    );
    if (!covering) return null;
    const template = await source.orm.public.ShiftTemplate.where({
      id: covering.shiftTemplateId,
    }).first();
    const employee = await source.orm.public.Employee.where({
      id: employeeId,
    }).first();
    if (!template || !employee) return null;
    const office = await source.orm.public.Office.where({
      id: employee.officeId,
    }).first();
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
      workingDays: template.workingDays ?? [],
    };
  }

  async isHoliday(
    officeId: string,
    workDate: string,
    tx?: DbTransaction,
  ): Promise<boolean> {
    const source = tx ?? this.prisma.db;
    const row = await source.orm.public.Holiday.where({
      officeId,
      date: workDate,
    }).first();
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
    const employee = await tx.orm.public.Employee.where({ id: employeeId })
      .forUpdate()
      .first();
    if (!employee)
      throw unprocessable('EMPLOYEE_NOT_FOUND', 'Employee not found.');
    return employee;
  }

  private async shiftTemplateOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.ShiftTemplate.where({
      id,
    }).first();
    if (!row)
      throw notFound('SHIFT_TEMPLATE_NOT_FOUND', 'Shift template not found.');
    return row;
  }

  private async assignmentOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.ScheduleAssignment.where({
      id,
    }).first();
    if (!row)
      throw notFound(
        'SCHEDULE_ASSIGNMENT_NOT_FOUND',
        'Schedule assignment not found.',
      );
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
    const row = await this.prisma.db.orm.public.ShiftTemplate.where({
      id,
    }).first();
    if (!row)
      throw unprocessable(
        'SHIFT_TEMPLATE_NOT_FOUND',
        'Shift template not found.',
      );
  }

  private async assertOfficeExists(id: string) {
    const row = await this.prisma.db.orm.public.Office.where({ id }).first();
    if (!row) throw unprocessable('OFFICE_NOT_FOUND', 'Office not found.');
  }
}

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
  workingDays: readonly number[];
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
  workingDays: readonly number[]; active: boolean; createdAt: Date; updatedAt: Date;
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
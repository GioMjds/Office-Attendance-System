import { DateTime } from 'luxon';

export interface WorkDateShift {
  readonly startTime: string;
  readonly endTime: string;
  readonly crossesMidnight: boolean;
}

function parseTimeToMinutes(value: string, field: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(value);
  if (!match) {
    throw new RangeError(
      `Invalid shift ${field} "${value}": expected HH:mm in 24-hour format.`,
    );
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

function previousDate(local: DateTime): string {
  const date = local.minus({ days: 1 }).toISODate();
  if (!date) {
    throw new RangeError('Could not compute the previous work date.');
  }
  return date;
}

export function workDate(
  timestampUtc: Date,
  officeTimezone: string,
  shift: WorkDateShift,
): string {
  const local = DateTime.fromJSDate(timestampUtc, { zone: officeTimezone });
  if (!local.isValid) {
    throw new RangeError(
      `Invalid timestamp or timezone "${officeTimezone}": ${local.invalidReason ?? 'invalid datetime'}.`,
    );
  }

  const today = local.toISODate();
  if (!today) throw new RangeError('Could not compute the work date.');

  if (!shift.crossesMidnight) return today;

  const startMinutes = parseTimeToMinutes(shift.startTime, 'startTime');
  const endMinutes = parseTimeToMinutes(shift.endTime, 'endTime');
  const minuteOfDay = local.hour * 60 + local.minute;

  if (minuteOfDay >= startMinutes) return today;
  if (minuteOfDay < endMinutes) return previousDate(local);

  const afterEnd = minuteOfDay - endMinutes;
  const beforeStart = startMinutes - minuteOfDay;
  return afterEnd < beforeStart ? previousDate(local) : today;
}

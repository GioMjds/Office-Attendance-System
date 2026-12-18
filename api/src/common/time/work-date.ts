import { DateTime } from 'luxon';

/**
 * The shift fields `workDate` needs. Times are local wall-clock times in the
 * office timezone, formatted `HH:mm` (24-hour).
 */
export interface WorkDateShift {
  readonly startTime: string;
  readonly endTime: string;
  readonly crossesMidnight: boolean;
}

function parseTimeToMinutes(value: string, field: string): number {
  // Accept the DB's `time` representation (HH:mm:ss) as well as HH:mm.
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

/**
 * The single source of truth for which calendar day a timestamp belongs to:
 * the work date in the office timezone (BR-2). An overnight shift belongs to
 * the date it started.
 *
 * - Same-day shift: the local calendar date in `officeTimezone`.
 * - Overnight shift, local time at/after `startTime`: that calendar date.
 * - Overnight shift, local time before `endTime` (the after-midnight tail,
 *   including exactly midnight): the previous calendar date.
 * - Overnight shift, local time in the daytime gap (`endTime`..`startTime`):
 *   the nearer shift instance wins — closer to the previous shift's end means
 *   the previous date, closer to (or equidistant with) the next shift's start
 *   means the current date. Punches in the gap are unusual (no shift covers
 *   them); the M3 calculator further pairs punches into sessions, and a
 *   clock-out reuses its open session's work date — this function is the
 *   fallback mapping used when no open session exists.
 *
 * Returns an ISO date string (`yyyy-MM-dd`). Throws `RangeError` for an
 * invalid timezone or malformed shift times — bad reference data must fail
 * loudly, never silently land on the wrong day.
 */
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

  if (minuteOfDay >= startMinutes) {
    return today;
  }
  if (minuteOfDay < endMinutes) {
    return previousDate(local);
  }

  const afterEnd = minuteOfDay - endMinutes;
  const beforeStart = startMinutes - minuteOfDay;
  return afterEnd < beforeStart ? previousDate(local) : today;
}

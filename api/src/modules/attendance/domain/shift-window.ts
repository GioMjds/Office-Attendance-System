import { DateTime } from 'luxon';

/** The shift fields the window math needs. `timezone` is the office tz. */
export interface ShiftWindowShift {
  readonly startTime: string; // HH:mm local wall-clock
  readonly endTime: string;
  readonly crossesMidnight: boolean;
  readonly graceMinutes: number;
  readonly timezone: string;
}

export interface ShiftWindow {
  readonly start: Date;
  readonly end: Date;
  readonly graceEnd: Date;
  readonly cutoffEnd: Date; // end + cutoffMinutes
}

export function shiftWindow(
  workDate: string,
  shift: ShiftWindowShift,
  cutoffMinutes: number,
): ShiftWindow {
  const startDt = wallClock(workDate, shift.startTime, shift.timezone, 'startTime');
  let endDate = workDate;
  if (shift.crossesMidnight) {
    const next = startDt.plus({ days: 1 }).toISODate();
    if (!next) throw new RangeError('Could not compute overnight shift end date.');
    endDate = next;
  }
  const endDt = wallClock(endDate, shift.endTime, shift.timezone, 'endTime');
  return {
    start: startDt.toJSDate(),
    end: endDt.toJSDate(),
    graceEnd: startDt.plus({ minutes: shift.graceMinutes }).toJSDate(),
    cutoffEnd: endDt.plus({ minutes: cutoffMinutes }).toJSDate(),
  };
}

function wallClock(date: string, time: string, zone: string, field: string): DateTime {
  // The DB stores `time` as HH:mm:ss; API input is HH:mm. Accept both.
  const isoTime = time.length === 5 ? `${time}:00` : time;
  const dt = DateTime.fromISO(`${date}T${isoTime}`, { zone });
  if (!dt.isValid)
    throw new RangeError(
      `Invalid shift ${field} "${time}" or timezone "${zone}" for date ${date}: ${dt.invalidReason ?? 'invalid datetime'}.`,
    );
  return dt;
}

import { DateTime } from "luxon";

/**
 * Normalizes a stored date-ish value to yyyy-MM-dd. LeaveRequest.startDate/endDate
 * are `Date` columns, so in practice they arrive as yyyy-MM-dd strings already
 * (like Holiday.date) and this is a slice; the Date branch keeps callers safe if a
 * timestamptz value (e.g. decidedAt) is ever passed by mistake.
 */
export function toDateOnly(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString().slice(0, 10)
    : value.slice(0, 10);
}

export function enumerateDateRange(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  let cursor = DateTime.fromISO(startDate);
  const end = DateTime.fromISO(endDate);
  while (cursor.isValid && cursor <= end) {
    const iso = cursor.toISODate();
    if (iso) dates.push(iso);
    cursor = cursor.plus({ days: 1 });
  }
  return dates;
}
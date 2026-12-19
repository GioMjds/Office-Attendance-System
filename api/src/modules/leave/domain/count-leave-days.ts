import { DateTime } from 'luxon';

export function countLeaveDays(
  startDate: string,
  endDate: string,
  workingDays: readonly number[],
  holidays: readonly string[],
): number {
  const start = DateTime.fromISO(startDate);
  const end = DateTime.fromISO(endDate);

  if (!start.isValid || !end.isValid || start > end) return 0;

  const working = new Set(workingDays);
  const holidaySet = new Set(holidays);

  let count = 0;
  let cursor = start;

  while (cursor <= end) {
    const isoDate = cursor.toISODate();
    if (isoDate && working.has(cursor.weekday) && !holidaySet.has(isoDate)) {
      count++;
    }
    cursor = cursor.plus({ days: 1 });
  }

  return count;
}

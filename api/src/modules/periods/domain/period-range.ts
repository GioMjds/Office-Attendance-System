import { DateTime } from 'luxon';

/** True when [start, end] is exactly one full calendar month. */
export function isCalendarMonth(start: string, end: string): boolean {
  const s = DateTime.fromISO(start, { zone: 'utc' });
  const e = DateTime.fromISO(end, { zone: 'utc' });
  if (!s.isValid || !e.isValid || e < s) return false;
  return (
    s.day === 1 &&
    s.year === e.year &&
    s.month === e.month &&
    e.day === s.daysInMonth
  );
}

/** Inclusive date-only ranges. Sharing a day counts as overlap. */
export function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

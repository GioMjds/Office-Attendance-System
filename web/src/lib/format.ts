import { DateTime } from 'luxon';

/** Date-only API values (YYYY-MM-DD) render as `19 Dec 2026`. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const dt = DateTime.fromISO(value);
  return dt.isValid ? dt.toFormat('dd LLL yyyy') : value;
}

/** ISO datetimes render in the browser's local zone. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const dt = DateTime.fromISO(value);
  return dt.isValid ? dt.toFormat('dd LLL yyyy, HH:mm') : value;
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return '—';
  const dt = DateTime.fromISO(value);
  return dt.isValid ? dt.toFormat('HH:mm') : value;
}

export function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return hours > 0
    ? `${hours}h ${String(minutes).padStart(2, '0')}m`
    : `${minutes}m`;
}

export function formatDays(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** Today as YYYY-MM-DD in the browser's zone (for date input defaults). */
export function todayIso(): string {
  return DateTime.now().toISODate();
}

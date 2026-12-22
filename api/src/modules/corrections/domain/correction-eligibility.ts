import { DateTime } from 'luxon';

export type PunchSide = 'in' | 'out';

export interface CorrectionPunchLike {
  readonly type: PunchSide;
  readonly occurredAt: Date;
}

export type CorrectionTimeError = 'FUTURE' | 'ORDER' | 'SPAN_TOO_LONG';

const MAX_SPAN_MS = 16 * 60 * 60 * 1000;

export function deriveMissingSides(
  punches: readonly CorrectionPunchLike[],
): readonly PunchSide[] {
  const sorted = [...punches].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
  );

  let open: boolean = false;
  let sawIn: boolean = false;
  let sawOut: boolean = false;

  for (const punch of sorted) {
    if (punch.type === 'in') {
      sawIn = true;
      if (!open) open = true;
    } else {
      sawOut = true;
      if (open) open = false;
    }
  }

  if (!sawIn && !sawOut) return ['in', 'out'];
  if (open) return ['out'];
  if (!sawIn) return ['in'];
  return [];
}

export function correctionTimeError(
  firstIn: Date,
  lastOut: Date,
  now: Date,
): CorrectionTimeError | null {
  if (firstIn.getTime() > now.getTime() || lastOut.getTime() > now.getTime())
    return 'FUTURE';
  if (lastOut.getTime() <= firstIn.getTime()) return 'ORDER';
  if (lastOut.getTime() - firstIn.getTime() > MAX_SPAN_MS)
    return 'SPAN_TOO_LONG';
  return null;
}

export function isWithinFilingWindow(workDate: string, today: string): boolean {
  const start = DateTime.fromISO(today).minus({ days: 14 }).toISODate();
  if (!start) return false;
  return workDate >= start && workDate <= today;
}

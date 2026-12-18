import { shiftWindow, type ShiftWindowShift } from './shift-window.js';

export type DayStatus =
  'present' | 'late' | 'absent' | 'on_leave' | 'holiday' | 'incomplete';

export interface CalculatorPunch {
  readonly type: 'in' | 'out';
  readonly occurredAt: Date;
}

export interface AttendanceCalculation {
  readonly firstIn: Date | null;
  readonly lastOut: Date | null;
  readonly workedMinutes: number;
  readonly lateMinutes: number;
  readonly status: DayStatus;
}

export interface CalculateInput {
  readonly punches: readonly CalculatorPunch[];
  readonly shift: ShiftWindowShift;
  readonly workDate: string; // yyyy-MM-dd (office-local)
  readonly isHoliday: boolean;
  readonly isOnLeave: boolean;
  readonly now: Date;
  readonly cutoffMinutes: number;
}

const MINUTE_MS = 60_000;

/**
 * Pure derivation of one AttendanceDay (BR-3/4/5).
 *
 * Pairing is total and defensive — HR adjustments can insert any sequence,
 * and the calculator must still produce one deterministic answer:
 * `in` opens a session (ignored if one is open), `out` closes it (ignored
 * if none is open). Worked minutes = sum of closed sessions, per-session
 * floor to whole minutes. Unpaid breaks are punch-out/in (BR-4);
 * breakMinutes is informational and ignored here.
 *
 * Status precedence (BR-5): holiday > on_leave > absent (no punches) >
 * incomplete (open session past cutoff) > late > present.
 * Note: "no punches" yields `absent` even before the cutoff in this pure
 * function; the service layer decides persistence (it only creates such a
 * day from the nightly job once the cutoff has passed).
 */
export function calculateAttendanceDay(
  input: CalculateInput,
): AttendanceCalculation {
  const win = shiftWindow(input.workDate, input.shift, input.cutoffMinutes);
  const sorted = [...input.punches].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
  );

  let open: Date | null = null;
  let firstIn: Date | null = null;
  let lastOut: Date | null = null;
  let workedMinutes = 0;
  for (const p of sorted) {
    if (p.type === 'in') {
      if (open === null) {
        open = p.occurredAt;
        if (firstIn === null) firstIn = p.occurredAt;
      }
    } else if (open !== null) {
      const mins = Math.floor(
        (p.occurredAt.getTime() - open.getTime()) / MINUTE_MS,
      );
      if (mins > 0) workedMinutes += mins;
      lastOut = p.occurredAt;
      open = null;
    }
  }
  const hasOpenSession = open !== null;

  // Late is measured from shift START, but only counts once past grace
  // (09:11 in, 09:00 start, 10 grace → lateMinutes 11 — scenario 2).
  let lateMinutes = 0;
  if (firstIn !== null) {
    const diff = Math.floor(
      (firstIn.getTime() - win.start.getTime()) / MINUTE_MS,
    );
    if (diff > input.shift.graceMinutes) lateMinutes = diff;
  }

  const pastCutoff = input.now.getTime() > win.cutoffEnd.getTime();
  let status: DayStatus;
  if (input.isHoliday) status = 'holiday';
  else if (input.isOnLeave) status = 'on_leave';
  else if (sorted.length === 0) status = 'absent';
  else if (pastCutoff && hasOpenSession) status = 'incomplete';
  else if (lateMinutes > 0) status = 'late';
  else status = 'present';

  return { firstIn, lastOut, workedMinutes, lateMinutes, status };
}

# M3 manual coding guide — 02: calculator (test-first)

Write the specs **first**, watch them fail (module missing), then implement.
No Nest, no Prisma in this part — pure functions under
`src/modules/attendance/domain/`. This is the mid-M3 gate: green spec here
before any endpoint code (plan §13).

Reference times used below (office tz `Asia/Manila`, UTC+8):
09:00 local = `01:00Z`, 18:00 local = `10:00Z`, 22:00 local = `14:00Z`,
06:00 local next day = `22:00Z`. 2026-01-05 is a Monday.

## 1. Write the specs first

`src/modules/attendance/domain/shift-window.spec.ts`:

```ts
import { shiftWindow } from './shift-window.js';

const regular = {
  startTime: '09:00',
  endTime: '18:00',
  crossesMidnight: false,
  graceMinutes: 10,
  timezone: 'Asia/Manila',
};

describe('shiftWindow', () => {
  it('same-day shift: start/end in office tz, grace and cutoff applied', () => {
    const w = shiftWindow('2026-01-05', regular, 120);
    expect(w.start.toISOString()).toBe('2026-01-05T01:00:00.000Z');
    expect(w.end.toISOString()).toBe('2026-01-05T10:00:00.000Z');
    expect(w.graceEnd.toISOString()).toBe('2026-01-05T01:10:00.000Z');
    expect(w.cutoffEnd.toISOString()).toBe('2026-01-05T12:00:00.000Z');
  });

  it('overnight shift ends the next local day', () => {
    const w = shiftWindow(
      '2026-01-05',
      { startTime: '22:00', endTime: '06:00', crossesMidnight: true, graceMinutes: 0, timezone: 'Asia/Manila' },
      60,
    );
    expect(w.start.toISOString()).toBe('2026-01-05T14:00:00.000Z');
    expect(w.end.toISOString()).toBe('2026-01-05T22:00:00.000Z');
    expect(w.cutoffEnd.toISOString()).toBe('2026-01-05T23:00:00.000Z');
  });

  it('invalid timezone throws RangeError (bad reference data fails loud)', () => {
    expect(() =>
      shiftWindow('2026-01-05', { ...regular, timezone: 'Nowhere/Special' }, 120),
    ).toThrow(RangeError);
  });
});
```

`src/modules/attendance/domain/attendance-calculator.spec.ts`:

```ts
import {
  calculateAttendanceDay,
  type CalculateInput,
} from './attendance-calculator.js';

const regular = {
  startTime: '09:00',
  endTime: '18:00',
  crossesMidnight: false,
  graceMinutes: 10,
  timezone: 'Asia/Manila',
};
const night = {
  startTime: '22:00',
  endTime: '06:00',
  crossesMidnight: true,
  graceMinutes: 0,
  timezone: 'Asia/Manila',
};
const D = (iso: string) => new Date(iso);
const punches = (pairs: [string, string][]) =>
  pairs.map(([type, at]) => ({ type: type as 'in' | 'out', occurredAt: D(at) }));

function calc(overrides: Partial<CalculateInput>): CalculateInput {
  return {
    punches: [],
    shift: regular,
    workDate: '2026-01-05',
    isHoliday: false,
    isOnLeave: false,
    now: D('2026-01-05T09:00:00Z'), // 17:00 Manila, before cutoff (12:00Z)
    cutoffMinutes: 120,
    ...overrides,
  };
}

describe('calculateAttendanceDay', () => {
  it('on time: present, full worked minutes', () => {
    const r = calculateAttendanceDay(calc({
      punches: punches([['in', '2026-01-05T01:00:00Z'], ['out', '2026-01-05T10:00:00Z']]),
    }));
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(540);
    expect(r.lateMinutes).toBe(0);
    expect(r.firstIn?.toISOString()).toBe('2026-01-05T01:00:00.000Z');
    expect(r.lastOut?.toISOString()).toBe('2026-01-05T10:00:00.000Z');
  });

  it('in exactly at grace boundary: present', () => {
    const r = calculateAttendanceDay(calc({
      punches: punches([['in', '2026-01-05T01:10:00Z'], ['out', '2026-01-05T10:00:00Z']]),
    }));
    expect(r.status).toBe('present');
    expect(r.lateMinutes).toBe(0);
  });

  it('in one minute past grace: late, lateMinutes measured from shift start (scenario 2)', () => {
    const r = calculateAttendanceDay(calc({
      punches: punches([['in', '2026-01-05T01:11:00Z'], ['out', '2026-01-05T10:00:00Z']]),
    }));
    expect(r.status).toBe('late');
    expect(r.lateMinutes).toBe(11);
  });

  it('early arrival: present, worked counted from actual first in', () => {
    const r = calculateAttendanceDay(calc({
      punches: punches([['in', '2026-01-05T00:20:00Z'], ['out', '2026-01-05T10:00:00Z']]),
    }));
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(580);
  });

  it('overnight shift: one day, present, ≈8h05m (scenario 1)', () => {
    const r = calculateAttendanceDay(calc({
      shift: night,
      punches: punches([['in', '2026-01-05T13:58:00Z'], ['out', '2026-01-05T22:03:00Z']]),
      now: D('2026-01-05T23:00:00Z'),
    }));
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(485);
  });

  it('multiple sessions: worked sums closed sessions, break excluded', () => {
    const r = calculateAttendanceDay(calc({
      punches: punches([
        ['in', '2026-01-05T01:00:00Z'], ['out', '2026-01-05T05:00:00Z'],
        ['in', '2026-01-05T06:00:00Z'], ['out', '2026-01-05T10:00:00Z'],
      ]),
    }));
    expect(r.workedMinutes).toBe(480);
    expect(r.status).toBe('present');
  });

  it('open session before cutoff: still present/late, open part not worked', () => {
    const r = calculateAttendanceDay(calc({
      punches: punches([['in', '2026-01-05T01:00:00Z']]),
    }));
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(0);
    expect(r.lastOut).toBeNull();
  });

  it('open session after cutoff: incomplete', () => {
    const r = calculateAttendanceDay(calc({
      punches: punches([['in', '2026-01-05T01:00:00Z']]),
      now: D('2026-01-05T12:01:00Z'), // after 18:00 + 120min cutoff
    }));
    expect(r.status).toBe('incomplete');
  });

  it('no punches after cutoff: absent', () => {
    const r = calculateAttendanceDay(calc({ now: D('2026-01-05T12:01:00Z') }));
    expect(r.status).toBe('absent');
    expect(r.workedMinutes).toBe(0);
    expect(r.firstIn).toBeNull();
  });

  it('no punches before cutoff: pure result absent (service layer simply does not persist yet)', () => {
    const r = calculateAttendanceDay(calc({}));
    expect(r.status).toBe('absent');
  });

  it('holiday with punches: holiday wins, worked still computed', () => {
    const r = calculateAttendanceDay(calc({
      isHoliday: true,
      punches: punches([['in', '2026-01-05T01:00:00Z'], ['out', '2026-01-05T10:00:00Z']]),
    }));
    expect(r.status).toBe('holiday');
    expect(r.workedMinutes).toBe(540);
  });

  it('holiday without punches: holiday, zero worked', () => {
    const r = calculateAttendanceDay(calc({ isHoliday: true }));
    expect(r.status).toBe('holiday');
    expect(r.workedMinutes).toBe(0);
  });

  it('approved leave with punches: on_leave wins over late, worked computed', () => {
    const r = calculateAttendanceDay(calc({
      isOnLeave: true,
      punches: punches([['in', '2026-01-05T02:00:00Z'], ['out', '2026-01-05T10:00:00Z']]),
    }));
    expect(r.status).toBe('on_leave');
    expect(r.lateMinutes).toBe(60);
  });

  it('holiday + leave: holiday wins (precedence)', () => {
    const r = calculateAttendanceDay(calc({ isHoliday: true, isOnLeave: true }));
    expect(r.status).toBe('holiday');
  });

  it('defensive pairing for adjustment artifacts: in,in,out,out counts one session', () => {
    const r = calculateAttendanceDay(calc({
      punches: punches([
        ['in', '2026-01-05T01:00:00Z'], ['in', '2026-01-05T01:30:00Z'],
        ['out', '2026-01-05T10:00:00Z'], ['out', '2026-01-05T10:30:00Z'],
      ]),
    }));
    expect(r.workedMinutes).toBe(540);
    expect(r.status).toBe('present');
  });

  it('timezone boundary: shift window is anchored in office tz, not UTC', () => {
    // 00:30 local Jan 6 = 16:30Z Jan 5: still before Jan 6 09:00 start → early, not late.
    const r = calculateAttendanceDay(calc({
      workDate: '2026-01-06',
      punches: punches([['in', '2026-01-05T16:30:00Z'], ['out', '2026-01-06T10:00:00Z']]),
      now: D('2026-01-06T09:00:00Z'),
    }));
    expect(r.status).toBe('present');
    expect(r.lateMinutes).toBe(0);
  });
});
```

✅ Checkpoint: `bunx vitest run src/modules/attendance/domain/` — both suites
fail with "module not found". That's your red. Now implement.

## 2. `src/modules/attendance/domain/shift-window.ts`

```ts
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
  const dt = DateTime.fromISO(`${date}T${time}:00`, { zone });
  if (!dt.isValid)
    throw new RangeError(
      `Invalid shift ${field} "${time}" or timezone "${zone}" for date ${date}: ${dt.invalidReason ?? 'invalid datetime'}.`,
    );
  return dt;
}
```

(This mirrors `common/time/work-date.ts`: bad reference data throws loudly,
never silently lands on a wrong instant.)

## 3. `src/modules/attendance/domain/attendance-calculator.ts`

```ts
import { shiftWindow, type ShiftWindowShift } from './shift-window.js';

export type DayStatus =
  | 'present'
  | 'late'
  | 'absent'
  | 'on_leave'
  | 'holiday'
  | 'incomplete';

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
export function calculateAttendanceDay(input: CalculateInput): AttendanceCalculation {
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
      const mins = Math.floor((p.occurredAt.getTime() - open.getTime()) / MINUTE_MS);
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
    const diff = Math.floor((firstIn.getTime() - win.start.getTime()) / MINUTE_MS);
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
```

✅ **Mid-M3 gate:** `bunx vitest run src/modules/attendance/domain/` — all
green. Optionally `bun run test:cov` and confirm `domain/` ≥90%. Do not write
endpoints until this passes; if a case surprises you, fix the *spec
expectation* only with a comment saying why (the matrix above is the plan's
contract — §5.4 of `doc/m3-schedules-attendance-plan.md`).

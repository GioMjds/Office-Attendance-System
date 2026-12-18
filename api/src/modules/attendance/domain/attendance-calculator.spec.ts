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
  pairs.map(([type, at]) => ({
    type: type as 'in' | 'out',
    occurredAt: D(at),
  }));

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
    const r = calculateAttendanceDay(
      calc({
        punches: punches([
          ['in', '2026-01-05T01:00:00Z'],
          ['out', '2026-01-05T10:00:00Z'],
        ]),
      }),
    );
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(540);
    expect(r.lateMinutes).toBe(0);
    expect(r.firstIn?.toISOString()).toBe('2026-01-05T01:00:00.000Z');
    expect(r.lastOut?.toISOString()).toBe('2026-01-05T10:00:00.000Z');
  });

  it('in exactly at grace boundary: present', () => {
    const r = calculateAttendanceDay(
      calc({
        punches: punches([
          ['in', '2026-01-05T01:10:00Z'],
          ['out', '2026-01-05T10:00:00Z'],
        ]),
      }),
    );
    expect(r.status).toBe('present');
    expect(r.lateMinutes).toBe(0);
  });

  it('in one minute past grace: late, lateMinutes measured from shift start (scenario 2)', () => {
    const r = calculateAttendanceDay(
      calc({
        punches: punches([
          ['in', '2026-01-05T01:11:00Z'],
          ['out', '2026-01-05T10:00:00Z'],
        ]),
      }),
    );
    expect(r.status).toBe('late');
    expect(r.lateMinutes).toBe(11);
  });

  it('early arrival: present, worked counted from actual first in', () => {
    const r = calculateAttendanceDay(
      calc({
        punches: punches([
          ['in', '2026-01-05T00:20:00Z'],
          ['out', '2026-01-05T10:00:00Z'],
        ]),
      }),
    );
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(580);
  });

  it('overnight shift: one day, present, ≈8h05m (scenario 1)', () => {
    const r = calculateAttendanceDay(
      calc({
        shift: night,
        punches: punches([
          ['in', '2026-01-05T13:58:00Z'],
          ['out', '2026-01-05T22:03:00Z'],
        ]),
        now: D('2026-01-05T23:00:00Z'),
      }),
    );
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(485);
  });

  it('multiple sessions: worked sums closed sessions, break excluded', () => {
    const r = calculateAttendanceDay(
      calc({
        punches: punches([
          ['in', '2026-01-05T01:00:00Z'],
          ['out', '2026-01-05T05:00:00Z'],
          ['in', '2026-01-05T06:00:00Z'],
          ['out', '2026-01-05T10:00:00Z'],
        ]),
      }),
    );
    expect(r.workedMinutes).toBe(480);
    expect(r.status).toBe('present');
  });

  it('open session before cutoff: still present/late, open part not worked', () => {
    const r = calculateAttendanceDay(
      calc({
        punches: punches([['in', '2026-01-05T01:00:00Z']]),
      }),
    );
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(0);
    expect(r.lastOut).toBeNull();
  });

  it('open session after cutoff: incomplete', () => {
    const r = calculateAttendanceDay(
      calc({
        punches: punches([['in', '2026-01-05T01:00:00Z']]),
        now: D('2026-01-05T12:01:00Z'), // after 18:00 + 120min cutoff
      }),
    );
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
    const r = calculateAttendanceDay(
      calc({
        isHoliday: true,
        punches: punches([
          ['in', '2026-01-05T01:00:00Z'],
          ['out', '2026-01-05T10:00:00Z'],
        ]),
      }),
    );
    expect(r.status).toBe('holiday');
    expect(r.workedMinutes).toBe(540);
  });

  it('holiday without punches: holiday, zero worked', () => {
    const r = calculateAttendanceDay(calc({ isHoliday: true }));
    expect(r.status).toBe('holiday');
    expect(r.workedMinutes).toBe(0);
  });

  it('approved leave with punches: on_leave wins over late, worked computed', () => {
    const r = calculateAttendanceDay(
      calc({
        isOnLeave: true,
        punches: punches([
          ['in', '2026-01-05T02:00:00Z'],
          ['out', '2026-01-05T10:00:00Z'],
        ]),
      }),
    );
    expect(r.status).toBe('on_leave');
    expect(r.lateMinutes).toBe(60);
  });

  it('holiday + leave: holiday wins (precedence)', () => {
    const r = calculateAttendanceDay(
      calc({ isHoliday: true, isOnLeave: true }),
    );
    expect(r.status).toBe('holiday');
  });

  it('defensive pairing for adjustment artifacts: in,in,out,out counts one session', () => {
    const r = calculateAttendanceDay(
      calc({
        punches: punches([
          ['in', '2026-01-05T01:00:00Z'],
          ['in', '2026-01-05T01:30:00Z'],
          ['out', '2026-01-05T10:00:00Z'],
          ['out', '2026-01-05T10:30:00Z'],
        ]),
      }),
    );
    expect(r.workedMinutes).toBe(540);
    expect(r.status).toBe('present');
  });

  it('timezone boundary: shift window is anchored in office tz, not UTC', () => {
    // 00:30 local Jan 6 = 16:30Z Jan 5: still before Jan 6 09:00 start → early, not late.
    const r = calculateAttendanceDay(
      calc({
        workDate: '2026-01-06',
        punches: punches([
          ['in', '2026-01-05T16:30:00Z'],
          ['out', '2026-01-06T10:00:00Z'],
        ]),
        now: D('2026-01-06T09:00:00Z'),
      }),
    );
    expect(r.status).toBe('present');
    expect(r.lateMinutes).toBe(0);
  });
});

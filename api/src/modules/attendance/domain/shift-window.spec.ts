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
      {
        startTime: '22:00',
        endTime: '06:00',
        crossesMidnight: true,
        graceMinutes: 0,
        timezone: 'Asia/Manila',
      },
      60,
    );
    expect(w.start.toISOString()).toBe('2026-01-05T14:00:00.000Z');
    expect(w.end.toISOString()).toBe('2026-01-05T22:00:00.000Z');
    expect(w.cutoffEnd.toISOString()).toBe('2026-01-05T23:00:00.000Z');
  });

  it('invalid timezone throws RangeError (bad reference data fails loud)', () => {
    expect(() =>
      shiftWindow(
        '2026-01-05',
        { ...regular, timezone: 'Nowhere/Special' },
        120,
      ),
    ).toThrow(RangeError);
  });
});

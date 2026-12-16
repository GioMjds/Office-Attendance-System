import { workDate, type WorkDateShift } from './work-date.js';

const DAY_SHIFT: WorkDateShift = {
  startTime: '09:00',
  endTime: '17:00',
  crossesMidnight: false,
};

const NIGHT_SHIFT: WorkDateShift = {
  startTime: '22:00',
  endTime: '06:00',
  crossesMidnight: true,
};

describe('workDate', () => {
  it('maps a normal day timestamp to its local calendar date', () => {
    expect(workDate(new Date('2026-06-15T10:00:00Z'), 'UTC', DAY_SHIFT)).toBe(
      '2026-06-15',
    );
  });

  it('ignores the UTC date when the office timezone differs (offset boundary)', () => {
    // 2026-06-15T01:00Z is already 09:00 on Jun 15 in Manila (+08)...
    expect(
      workDate(new Date('2026-06-15T01:00:00Z'), 'Asia/Manila', DAY_SHIFT),
    ).toBe('2026-06-15');
    // ...but still 21:00 on Jun 14 in New York (-04 in June).
    expect(
      workDate(new Date('2026-06-15T01:00:00Z'), 'America/New_York', DAY_SHIFT),
    ).toBe('2026-06-14');
  });

  it('maps an overnight evening punch to the date the shift started', () => {
    // Mon Jun 15, 23:00 in Manila.
    expect(
      workDate(new Date('2026-06-15T15:00:00Z'), 'Asia/Manila', NIGHT_SHIFT),
    ).toBe('2026-06-15');
  });

  it('maps an after-midnight overnight punch to the previous date', () => {
    // Tue Jun 16, 02:00 in Manila — still Monday's shift.
    expect(
      workDate(new Date('2026-06-15T18:00:00Z'), 'Asia/Manila', NIGHT_SHIFT),
    ).toBe('2026-06-15');
  });

  it('treats exactly midnight as part of the previous overnight shift', () => {
    // Tue Jun 16, 00:00 in Manila.
    expect(
      workDate(new Date('2026-06-15T16:00:00Z'), 'Asia/Manila', NIGHT_SHIFT),
    ).toBe('2026-06-15');
  });

  it('assigns gap timestamps to the nearer shift instance', () => {
    // Tue Jun 16, 12:00 Manila: 6h after the ended shift, 10h before the next.
    expect(
      workDate(new Date('2026-06-16T04:00:00Z'), 'Asia/Manila', NIGHT_SHIFT),
    ).toBe('2026-06-15');
    // Tue Jun 16, 18:00 Manila: 4h before tonight's shift starts.
    expect(
      workDate(new Date('2026-06-16T10:00:00Z'), 'Asia/Manila', NIGHT_SHIFT),
    ).toBe('2026-06-16');
  });

  it('stays correct across a DST spring-forward in a DST timezone', () => {
    // America/New_York springs forward 2026-03-08 02:00 -> 03:00.
    // 06:30Z = 01:30 EST (before the jump): still Mar 7's night shift.
    expect(
      workDate(
        new Date('2026-03-08T06:30:00Z'),
        'America/New_York',
        NIGHT_SHIFT,
      ),
    ).toBe('2026-03-07');
    // 07:30Z = 03:30 EDT (after the jump): still Mar 7's night shift.
    expect(
      workDate(
        new Date('2026-03-08T07:30:00Z'),
        'America/New_York',
        NIGHT_SHIFT,
      ),
    ).toBe('2026-03-07');
    // Same instant with a day shift is plainly Mar 8 local.
    expect(
      workDate(new Date('2026-03-08T07:30:00Z'), 'America/New_York', DAY_SHIFT),
    ).toBe('2026-03-08');
  });

  it('throws on an invalid timezone', () => {
    expect(() =>
      workDate(
        new Date('2026-06-15T10:00:00Z'),
        'Mars/Olympus_Mons',
        DAY_SHIFT,
      ),
    ).toThrow(RangeError);
  });

  it('throws on a malformed shift time', () => {
    expect(() =>
      workDate(new Date('2026-06-15T10:00:00Z'), 'UTC', {
        startTime: '9am',
        endTime: '17:00',
        crossesMidnight: true,
      }),
    ).toThrow(RangeError);
  });
});

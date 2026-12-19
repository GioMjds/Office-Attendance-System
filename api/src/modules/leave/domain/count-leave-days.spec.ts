import { countLeaveDays } from './count-leave-days.js';

describe('countLeaveDays', () => {
  const MON_FRI = [1, 2, 3, 4, 5];

  it('scenario 5: Mon–Fri containing a Wednesday holiday counts 4', () => {
    // 2026-01-05 is a Monday; 2026-01-07 Wednesday is the holiday.
    expect(
      countLeaveDays('2026-01-05', '2026-01-09', MON_FRI, ['2026-01-07']),
    ).toBe(4);
  });

  it('plain Mon–Fri work week counts 5', () => {
    expect(countLeaveDays('2026-01-05', '2026-01-09', MON_FRI, [])).toBe(5);
  });

  it('weekends are excluded (Fri–Mon counts 2)', () => {
    expect(countLeaveDays('2026-01-09', '2026-01-12', MON_FRI, [])).toBe(2);
  });

  it('weekend-only range counts 0', () => {
    expect(countLeaveDays('2026-01-10', '2026-01-11', MON_FRI, [])).toBe(0);
  });

  it('single working day counts 1; single holiday counts 0', () => {
    expect(countLeaveDays('2026-01-05', '2026-01-05', MON_FRI, [])).toBe(1);
    expect(
      countLeaveDays('2026-01-05', '2026-01-05', MON_FRI, ['2026-01-05']),
    ).toBe(0);
  });

  it('holidays outside the range are ignored', () => {
    expect(
      countLeaveDays('2026-01-05', '2026-01-06', MON_FRI, ['2025-12-25']),
    ).toBe(2);
  });

  it('weekend-worker schedule counts Sat/Sun instead', () => {
    expect(countLeaveDays('2026-01-10', '2026-01-11', [6, 7], [])).toBe(2);
    expect(countLeaveDays('2026-01-10', '2026-01-11', MON_FRI, [])).toBe(0);
  });

  it('inverted range counts 0 (service rejects before this)', () => {
    expect(countLeaveDays('2026-01-09', '2026-01-05', MON_FRI, [])).toBe(0);
  });
});

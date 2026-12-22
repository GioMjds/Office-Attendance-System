import {
  correctionTimeError,
  deriveMissingSides,
  isWithinFilingWindow,
  type CorrectionPunchLike,
} from './correction-eligibility.js';

const at = (iso: string) => new Date(iso);
const p = (type: 'in' | 'out', iso: string): CorrectionPunchLike => ({
  type,
  occurredAt: at(iso),
});

describe('deriveMissingSides', () => {
  it('no punches: both sides missing', () => {
    expect(deriveMissingSides([])).toEqual(['in', 'out']);
  });

  it('in only (open session): out missing', () => {
    expect(deriveMissingSides([p('in', '2026-01-05T01:00:00Z')])).toEqual([
      'out',
    ]);
  });

  it('out only (stray out): in missing', () => {
    expect(deriveMissingSides([p('out', '2026-01-05T10:00:00Z')])).toEqual([
      'in',
    ]);
  });

  it('in + out (one closed session): nothing missing', () => {
    expect(
      deriveMissingSides([
        p('in', '2026-01-05T01:00:00Z'),
        p('out', '2026-01-05T10:00:00Z'),
      ]),
    ).toEqual([]);
  });

  it('in, in, out: second in ignored while open — nothing missing', () => {
    expect(
      deriveMissingSides([
        p('in', '2026-01-05T01:00:00Z'),
        p('in', '2026-01-05T01:30:00Z'),
        p('out', '2026-01-05T10:00:00Z'),
      ]),
    ).toEqual([]);
  });

  it('in, out, in: break pair then reopened — out missing', () => {
    expect(
      deriveMissingSides([
        p('in', '2026-01-05T01:00:00Z'),
        p('out', '2026-01-05T05:00:00Z'),
        p('in', '2026-01-05T06:00:00Z'),
      ]),
    ).toEqual(['out']);
  });

  it('out, in, out: stray out, then session — nothing missing', () => {
    expect(
      deriveMissingSides([
        p('out', '2026-01-05T00:30:00Z'),
        p('in', '2026-01-05T01:00:00Z'),
        p('out', '2026-01-05T10:00:00Z'),
      ]),
    ).toEqual([]);
  });

  it('in, out, in, out (two closed sessions): nothing missing', () => {
    expect(
      deriveMissingSides([
        p('in', '2026-01-05T01:00:00Z'),
        p('out', '2026-01-05T05:00:00Z'),
        p('in', '2026-01-05T06:00:00Z'),
        p('out', '2026-01-05T10:00:00Z'),
      ]),
    ).toEqual([]);
  });

  it('out, out: still only in missing', () => {
    expect(
      deriveMissingSides([
        p('out', '2026-01-05T09:00:00Z'),
        p('out', '2026-01-05T10:00:00Z'),
      ]),
    ).toEqual(['in']);
  });

  it('unsorted input is sorted internally; caller array is not mutated', () => {
    const input = [
      p('out', '2026-01-05T10:00:00Z'),
      p('in', '2026-01-05T01:00:00Z'),
    ];
    expect(deriveMissingSides(input)).toEqual([]);
    expect(input[0]?.type).toBe('out');
  });
});

describe('correctionTimeError', () => {
  const now = at('2026-01-20T12:00:00Z');

  it('normal 8h pair: valid', () => {
    expect(
      correctionTimeError(
        at('2026-01-20T01:00:00Z'),
        at('2026-01-20T09:00:00Z'),
        now,
      ),
    ).toBeNull();
  });

  it('exactly 16h: valid (boundary is inclusive)', () => {
    expect(
      correctionTimeError(
        at('2026-01-19T08:00:00Z'),
        at('2026-01-20T00:00:00Z'),
        now,
      ),
    ).toBeNull();
  });

  it('16h + 1 minute: SPAN_TOO_LONG', () => {
    expect(
      correctionTimeError(
        at('2026-01-19T08:00:00Z'),
        at('2026-01-20T00:01:00Z'),
        now,
      ),
    ).toBe('SPAN_TOO_LONG');
  });

  it('out == in (zero-length session): ORDER', () => {
    expect(
      correctionTimeError(
        at('2026-01-20T09:00:00Z'),
        at('2026-01-20T09:00:00Z'),
        now,
      ),
    ).toBe('ORDER');
  });

  it('out before in: ORDER', () => {
    expect(
      correctionTimeError(
        at('2026-01-20T10:00:00Z'),
        at('2026-01-20T09:00:00Z'),
        now,
      ),
    ).toBe('ORDER');
  });

  it('firstIn after now: FUTURE', () => {
    expect(
      correctionTimeError(
        at('2026-01-20T13:00:00Z'),
        at('2026-01-20T14:00:00Z'),
        now,
      ),
    ).toBe('FUTURE');
  });

  it('lastOut after now (sane in): FUTURE', () => {
    expect(
      correctionTimeError(
        at('2026-01-20T01:00:00Z'),
        at('2026-01-20T13:00:00Z'),
        now,
      ),
    ).toBe('FUTURE');
  });
});

describe('isWithinFilingWindow', () => {
  const today = '2026-01-20';

  it('today itself: inside (14 days back, inclusive)', () => {
    expect(isWithinFilingWindow('2026-01-20', today)).toBe(true);
  });

  it('today − 14: inside (boundary is inclusive)', () => {
    expect(isWithinFilingWindow('2026-01-06', today)).toBe(true);
  });

  it('today − 15: outside', () => {
    expect(isWithinFilingWindow('2026-01-05', today)).toBe(false);
  });

  it('tomorrow: outside (no future corrections)', () => {
    expect(isWithinFilingWindow('2026-01-21', today)).toBe(false);
  });

  it('long past: outside', () => {
    expect(isWithinFilingWindow('2025-12-01', today)).toBe(false);
  });
});

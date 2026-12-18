import { rangesOverlap } from './range-overlap.js';

describe('rangesOverlap', () => {
  const r = (effectiveFrom: string, effectiveTo: string | null) => ({
    effectiveFrom,
    effectiveTo,
  });

  it('adjacent ranges do not overlap (one ends Jan 10, other starts Jan 11)', () => {
    expect(
      rangesOverlap(r('2026-01-01', '2026-01-10'), r('2026-01-11', null)),
    ).toBe(false);
  });

  it('sharing the boundary day overlaps', () => {
    expect(
      rangesOverlap(r('2026-01-01', '2026-01-10'), r('2026-01-10', null)),
    ).toBe(true);
  });

  it('open-ended vs closed inside it overlaps', () => {
    expect(
      rangesOverlap(r('2026-01-05', null), r('2026-01-01', '2026-01-31')),
    ).toBe(true);
  });

  it('fully disjoint ranges do not overlap', () => {
    expect(
      rangesOverlap(
        r('2026-01-01', '2026-01-31'),
        r('2026-02-01', '2026-02-28'),
      ),
    ).toBe(false);
  });
});

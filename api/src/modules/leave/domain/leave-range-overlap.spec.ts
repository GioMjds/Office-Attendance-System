// api/src/modules/leave/domain/leave-range-overlap.spec.ts
import { leaveRangesOverlap } from './leave-range-overlap.js';

describe('leaveRangesOverlap', () => {
  const r = (startDate: string, endDate: string) => ({ startDate, endDate });

  it('adjacent ranges do not overlap (ends Fri, starts Mon)', () => {
    expect(
      leaveRangesOverlap(
        r('2026-01-05', '2026-01-09'),
        r('2026-01-12', '2026-01-13'),
      ),
    ).toBe(false);
  });

  it('sharing one boundary day overlaps', () => {
    expect(
      leaveRangesOverlap(
        r('2026-01-05', '2026-01-09'),
        r('2026-01-09', '2026-01-13'),
      ),
    ).toBe(true);
  });

  it('contained and identical ranges overlap', () => {
    expect(
      leaveRangesOverlap(
        r('2026-01-05', '2026-01-16'),
        r('2026-01-07', '2026-01-08'),
      ),
    ).toBe(true);
    expect(
      leaveRangesOverlap(
        r('2026-01-05', '2026-01-09'),
        r('2026-01-05', '2026-01-09'),
      ),
    ).toBe(true);
  });

  it('fully disjoint ranges do not overlap (either order)', () => {
    expect(
      leaveRangesOverlap(
        r('2026-02-02', '2026-02-04'),
        r('2026-01-05', '2026-01-09'),
      ),
    ).toBe(false);
  });
});

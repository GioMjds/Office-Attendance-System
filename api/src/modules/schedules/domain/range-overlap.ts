export interface DateRange {
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
}

const OPEN_END = '9999-12-31';

export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  const aTo = a.effectiveTo ?? OPEN_END;
  const bTo = b.effectiveTo ?? OPEN_END;
  return a.effectiveFrom <= bTo && b.effectiveFrom <= aTo;
}

export interface LeaveDateRange {
  readonly startDate: string;
  readonly endDate: string;
}

export function leaveRangesOverlap(a: LeaveDateRange, b: LeaveDateRange): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

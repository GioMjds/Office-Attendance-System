export interface PeriodLockedPayload {
  periodId: string;
  lockedBy: string;
}

export interface PeriodUnlockedPayload {
  periodId: string;
  unlockedBy: string;
}

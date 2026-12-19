export interface LedgerEntryLike {
  readonly deltaDays: number;
}

export function sumLedgerEntries(entries: readonly LedgerEntryLike[]): number {
  return entries.reduce((sum, e) => sum + e.deltaDays, 0);
}

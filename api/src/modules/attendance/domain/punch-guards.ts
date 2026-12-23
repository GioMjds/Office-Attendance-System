/** Maximum open-session span for a punch pair (16h, per P2.2 §4.1). */
export const MAX_SESSION_MS = 16 * 60 * 60 * 1000;

export function isFutureTimestamp(at: Date, now: Date): boolean {
  return at.getTime() > now.getTime();
}

export function exceedsMaxSession(openedAt: Date, endedAt: Date): boolean {
  return endedAt.getTime() - openedAt.getTime() > MAX_SESSION_MS;
}

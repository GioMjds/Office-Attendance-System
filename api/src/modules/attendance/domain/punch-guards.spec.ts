import { describe, expect, it } from 'vitest';
import {
  exceedsMaxSession,
  isFutureTimestamp,
  MAX_SESSION_MS,
} from './punch-guards.js';

describe('isFutureTimestamp', () => {
  it('timestamp after now is future', () => {
    expect(
      isFutureTimestamp(
        new Date('2026-01-21T12:00:01Z'),
        new Date('2026-01-21T12:00:00Z'),
      ),
    ).toBe(true);
  });

  it('timestamp equal to now is not future', () => {
    const now = new Date('2026-01-21T12:00:00Z');
    expect(isFutureTimestamp(now, now)).toBe(false);
  });

  it('timestamp before now is not future', () => {
    expect(
      isFutureTimestamp(
        new Date('2026-01-21T11:59:59Z'),
        new Date('2026-01-21T12:00:00Z'),
      ),
    ).toBe(false);
  });
});

describe('exceedsMaxSession', () => {
  const openedAt = new Date('2026-01-21T01:00:00Z'); // 09:00 Manila

  it('span over 16h exceeds the max session', () => {
    expect(
      exceedsMaxSession(openedAt, new Date(openedAt.getTime() + MAX_SESSION_MS + 1)),
    ).toBe(true);
  });

  it('span of exactly 16h does not exceed the max session', () => {
    expect(
      exceedsMaxSession(openedAt, new Date(openedAt.getTime() + MAX_SESSION_MS)),
    ).toBe(false);
  });

  it('ordinary shift span does not exceed the max session', () => {
    expect(
      exceedsMaxSession(openedAt, new Date('2026-01-21T10:00:00Z')),
    ).toBe(false);
  });

  it('end before start does not exceed (ordering is guarded elsewhere)', () => {
    expect(
      exceedsMaxSession(openedAt, new Date('2026-01-21T00:00:00Z')),
    ).toBe(false);
  });
});

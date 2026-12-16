import { ClockService } from './clock.service.js';

describe('ClockService', () => {
  it('returns the current instant', () => {
    const before = Date.now();
    const now = new ClockService().now();
    const after = Date.now();

    expect(now).toBeInstanceOf(Date);
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(now.getTime()).toBeLessThanOrEqual(after);
  });

  it('returns a fixed instant under fake timers', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    try {
      expect(new ClockService().now().toISOString()).toBe(
        '2026-06-15T12:00:00.000Z',
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

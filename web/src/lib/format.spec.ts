import { describe, expect, it } from 'vitest';
import { formatDays, formatMinutes } from './format';

describe('format', () => {
  it('renders minutes as hours and minutes', () => {
    expect(formatMinutes(0)).toBe('0m');
    expect(formatMinutes(45)).toBe('45m');
    expect(formatMinutes(60)).toBe('1h 00m');
    expect(formatMinutes(125)).toBe('2h 05m');
  });

  it('pluralizes day counts', () => {
    expect(formatDays(1)).toBe('1 day');
    expect(formatDays(2)).toBe('2 days');
  });
});

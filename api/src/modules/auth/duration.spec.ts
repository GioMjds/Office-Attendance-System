import { parseDurationToSeconds } from './duration.js';

describe('parseDurationToSeconds', () => {
  it('parses suffixed durations to seconds', () => {
    expect(parseDurationToSeconds('15m')).toBe(900);
    expect(parseDurationToSeconds('7d')).toBe(604_800);
    expect(parseDurationToSeconds('2h')).toBe(7_200);
    expect(parseDurationToSeconds('3600s')).toBe(3_600);
    expect(parseDurationToSeconds('45s')).toBe(45);
  });

  it('parses a bare number as seconds', () => {
    expect(parseDurationToSeconds('3600')).toBe(3_600);
    expect(parseDurationToSeconds('0')).toBe(0);
  });

  it('trims surrounding whitespace', () => {
    expect(parseDurationToSeconds(' 15m ')).toBe(900);
  });

  it.each(['15x', '', 'm', '-5m', '1.5h', '15 m', '15M'])(
    'throws for invalid duration %j',
    (value) => {
      expect(() => parseDurationToSeconds(value)).toThrow(/Invalid duration/);
    },
  );
});

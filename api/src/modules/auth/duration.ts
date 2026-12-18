const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400 } as const;

export function parseDurationToSeconds(value: string): number {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const match = /^(\d+)([smhd])$/.exec(trimmed);
  if (!match)
    throw new Error(
      `Invalid duration "${value}"; expected e.g. "15m", "7d", "3600s".`,
    );
  return Number(match[1]) * UNIT_SECONDS[match[2] as keyof typeof UNIT_SECONDS];
}

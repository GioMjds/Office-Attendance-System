export function isUniqueViolation(err: unknown): boolean {
  return (err as { sqlState?: unknown }).sqlState === '23505';
}

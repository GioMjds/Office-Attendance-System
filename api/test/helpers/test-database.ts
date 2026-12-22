import { Client } from 'pg';

/**
 * Test-database bootstrap helpers (integration/e2e suites, from M2).
 *
 * The guard rail is the point: reset helpers refuse any database whose name
 * does not end in `_test`, so a misconfigured `TEST_DATABASE_URL` can never
 * truncate the dev database.
 */

/** Storage table names from `prisma/contract.prisma` (`@@map` values). */
export const TEST_TABLES = [
  'audit_log',
  'leave_ledger',
  'leave_request',
  'correction_request',
  'leave_type',
  'pay_period',
  'attendance_day',
  'punch',
  'schedule_assignment',
  'holiday',
  'refresh_token',
  'employee',
  'department',
  'shift_template',
  'office',
] as const;

export function testDatabaseName(databaseUrl: string): string {
  const { pathname } = new URL(databaseUrl);
  return decodeURIComponent(pathname.replace(/^\//, ''));
}

export function assertTestDatabaseUrl(databaseUrl: string): string {
  const name = testDatabaseName(databaseUrl);
  if (!name.endsWith('_test')) {
    throw new Error(
      `Refusing to use database "${name}" as a test database: ` +
        'the database name must end in "_test".',
    );
  }
  return name;
}

/**
 * Truncates every application table (children first via CASCADE) on the
 * test database. Call between integration tests; never against a non-test
 * database — this asserts first.
 */
export async function resetTestDatabase(databaseUrl: string): Promise<void> {
  assertTestDatabaseUrl(databaseUrl);
  const client = new Client({ connectionString: databaseUrl });
  try {
    await client.connect();
    await client.query(
      `TRUNCATE TABLE ${TEST_TABLES.map((table) => `"${table}"`).join(', ')} CASCADE`,
    );
  } finally {
    await client.end();
  }
}

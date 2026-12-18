import { Client } from 'pg';

/**
 * Creates the test database (`oas_test`) if it does not exist yet.
 * The Postgres service container only auto-creates POSTGRES_DB, so CI needs
 * this before `prisma db init` can create the schema. Safe to re-run.
 */
const testUrl = new URL(
  process.env['TEST_DATABASE_URL'] ??
    'postgresql://oas:oas@localhost:5433/oas_test',
);
const dbName = decodeURIComponent(testUrl.pathname.replace(/^\//, ''));
if (!/^[a-z_][a-z0-9_]*$/.test(dbName)) {
  throw new Error(`Refusing unsafe database name "${dbName}".`);
}
if (!dbName.endsWith('_test')) {
  throw new Error(`Refusing to create non-test database "${dbName}".`);
}

const adminUrl = new URL(testUrl);
adminUrl.pathname = '/postgres';

const client = new Client({ connectionString: adminUrl.toString() });
await client.connect();
const { rowCount } = await client.query(
  'SELECT 1 FROM pg_database WHERE datname = $1',
  [dbName],
);
if (!rowCount) {
  await client.query(`CREATE DATABASE "${dbName}"`);
}
await client.end();
console.log(`Test database "${dbName}" ready.`);

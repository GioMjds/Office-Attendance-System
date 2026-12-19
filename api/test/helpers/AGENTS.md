# AGENTS.md

Scope: api/test/helpers/ - test infrastructure: database creation, app bootstrapping, and shared test utilities.

## In this codebase
- create-test-database.ts — sets up an in-memory or isolated Postgres schema for the test runner. Must be invoked via bun run test:integration; not usable in plain bun run test.
- create-test-app.ts — boots the Nest app for e2e tests. Exports the http client and app instance.
- test-database.ts / test-database.spec.ts — thin wrapper around the Prisma client configured for test environments.

## Rules
- Run integration tests only: bun run test:integration. Do not use create-test-database.ts output with bun run test — the DB will be empty and tests will fail.
- Import test helpers by their full .js path (no barrel files). Example: import { createTestApp } from ./helpers/create-test-app.js.
- Each test file owns its DB cleanup. Do not rely on global teardown alone — pair beforeAll / afterAll with the helpers start/stop.

## Gotchas
- The test database helper is NOT auto-included in unit test runs. If you need a DB in a unit test, you must import the helper explicitly — or mock PrismaService instead.
- create-test-app.ts configures CORS_ORIGINS from .env.test. Do not assume the same origins as .env.local; the two may differ.

## Reference
- Global NestJS rules: ../../AGENTS.md.

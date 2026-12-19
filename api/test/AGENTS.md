# AGENTS.md

Scope: api/test/ - e2e and integration test files.

## In this codebase
- test/AGENTS.md lists per-file guidance. E2E specs live under test/ with glob pattern **/*.e2e-spec.ts (included in vitest.config.e2e.ts).
- Integration tests use vitest.config.integration.ts and are run with bun run test:integration.
- Helper files (test/helpers/) are imported by test files; they are NOT auto-discovered.

## Rules
- Run unit tests with bun run test (Vitest). Run e2e with bun run test:e2e. Run integration with bun run test:integration.
- When adding a new e2e spec, place it as test/<feature>.e2e-spec.ts.
- Test helpers in test/helpers/ are shared via explicit imports; do not expect them to be globally available.

## Gotchas
- vitest.config.e2e.ts only includes **/*.e2e-spec.ts under test/. Specs elsewhere are ignored — do not put e2e tests in src/ or modules/.
- Test Database (test/helpers/create-test-database.ts) must be run via bun run test:integration or the DB will be empty. Do not use it in plain bun run test.

## Reference
- Global NestJS rules: ../../AGENTS.md.

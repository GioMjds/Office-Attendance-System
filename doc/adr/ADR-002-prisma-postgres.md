# ADR-002: Prisma 8 (contract-first) + PostgreSQL

Status: accepted (M1) — supersedes the TypeORM choice in
`docs/03-architecture.md` decision D-1 and `docs/04-libraries.md`.

## Context

The plan assumed TypeORM entities with generated migrations. The project
was instead scaffolded on the Prisma 8 ORM family (`@prisma/orm-postgres`),
where the schema is a hand-written contract
(`api/prisma/contract.prisma`) compiled to `contract.json`/`contract.d.ts`,
and queries are typed against it. The full MVP data model — including
check/exclusion-style constraints (manager ≠ self, one open schedule per
employee, accrual-grant uniqueness, adjustment-reason checks) — is already
modeled there.

## Decision

Keep Prisma 8 + PostgreSQL as the data layer:

- Edit `api/prisma/contract.prisma`, then `bun run contract:emit`.
- Create/apply schema with `bun run db:init` (`prisma db init`);
  inspect with `bun run migration:status`.
- Inject the global `PrismaService`; query via `prisma.db.orm.*`
  (raw SQL only via `db.raw.sql` where the ORM cannot express a shape).
- Multi-write operations run in `prisma.db.transaction(...)`; audit rows
  written by `AuditService` join the caller's transaction (M2).

`synchronize`-style shortcuts are not used: the contract is the schema,
and generated files (`contract.json`, `contract.d.ts`) are never edited
by hand.

## Consequences

- The plan's TypeORM steps map to contract edits + `contract:emit` +
  `db:init` at each milestone (M2–M5 entities already exist in the
  contract, so those milestones are behavior-only).
- Vitest (not Jest) and Zod `StandardSchemaValidationPipe` (not
  class-validator `ValidationPipe`) are the accepted equivalents for
  testing and edge validation; the runtime is Bun with the
  `@nestjs/platform-node` adapter.
- Risk: Prisma 8 is pre-release (`8.0.0-rc.*`). M2 shipped on it without
  tooling instability (contract edits + `db:init` used throughout, CI
  green), so the revisit trigger is now: instability actually observed in
  M3 — swapping means re-modelling the same contract, not redesigning the
  modules.

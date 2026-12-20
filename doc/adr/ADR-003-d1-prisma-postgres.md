# ADR-003: D-1 — Prisma 8 (contract-first) + PostgreSQL

Status: accepted (M1) — implementation detail in ADR-002.

## Context

The original plan assumed TypeORM entities with generated migrations.
The project was scaffolded on the Prisma 8 ORM family
(`@prisma/orm-postgres`), where `api/prisma/contract.prisma` is the
hand-written schema source of truth, compiled to
`contract.json`/`contract.d.ts` and applied with `bun run db:init`.
The full MVP data model — including the constraints the domain relies
on (manager ≠ self, no overlapping schedule assignments, one accrual
grant per employee/type/year, adjustment reason required) — is already
modeled in the contract.

## Decision

PostgreSQL via the Prisma 8 contract-first client. Schema changes are
contract edits followed by `bun run contract:emit` and `db:init`;
generated files are never hand-edited. All queries go through the
global `PrismaService` (`prisma.db.orm.*` builder chains); multi-write
operations run inside `prisma.db.transaction(...)`, with audit rows
joining the caller's transaction.

## Alternatives considered

- **TypeORM (original plan):** entity classes + migration scripts.
  Rejected once the contract modeled every MVP table and constraint;
  the migration workflow maps onto contract edits (ADR-002).
- **Other ORMs (Drizzle, raw SQL):** more hand-written query code for
  the same schema; Drizzle remains the documented fallback if the
  pre-release Prisma 8 toolchain (§9 risk) misbehaves.

## Consequences

- Milestones M2–M5 were behavior-only: their tables already existed in
  the contract, so no per-milestone schema step was needed.
- `synchronize`-style shortcuts are never used; the contract is the
  schema, and `db:init` is additive-only (destructive convergence is
  manual, as happened once for the widened role check in M4).

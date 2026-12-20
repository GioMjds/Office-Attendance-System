# OAS API — Office Attendance System

NestJS API (modular monolith) for the Office Attendance System: shift-aware
attendance, leave with ledger-backed balances, pay-period locking and CSV
export, role/scope authorization, and an audit trail.
See [`../doc/`](../doc/) for project context, functional specs, and the
implementation plan; decisions live in `../doc/adr/`.

## Setup (from a fresh clone)

```bash
cd api
cp .env.example .env        # then fill in real secrets
bun install
docker compose up -d        # Postgres 16 on 5432 (dev) and 5433 (test)
bun run db:init             # create/apply the contract schema
bunx prisma db init --db "postgresql://oas:oas@localhost:5433/oas_test"  # test DB schema (e2e)
bun run seed                # optional: HR admin hr@oas.local / ChangeMe123!
bun run start:dev           # API on PORT (default 4000)
```

Swagger/OpenAPI: <http://localhost:4000/docs> ·
Health: `GET /health/live`, `GET /health/ready` (includes a DB ping).

## Commands

| Command                    | What it does                                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `bun run start:dev`        | Dev server (watch)                                                                                                |
| `bun run build`            | Production build to `dist/`                                                                                       |
| `bun run lint`             | oxlint (type-aware) over `src/` and `test/`                                                                       |
| `bun run format`           | Prettier over `src/` and `test/`                                                                                  |
| `bun run test`             | Unit tests (Vitest)                                                                                               |
| `bun run test:e2e`         | E2E tests (Vitest + Supertest)                                                                                    |
| `bun run contract:emit`    | Regenerate `prisma/contract.json` / `.d.ts` after editing the contract                                            |
| `bun run db:init`          | Create/apply schema in the database                                                                               |
| `bun run seed`             | Seed dev DB with the demo company: HR/super/payroll, 2 managers, EMP-001…010 on day + night shifts (`hr@oas.local` / `ChangeMe123!`, override with `SEED_ADMIN_*`; see root README) |
| `bun run migration:status` | Show migration status                                                                                             |

## Layout

- `src/main.ts` — bootstrap: NodeAdapter, helmet, `/api/v1` prefix + URI
  versioning, Swagger at `/docs`.
- `src/app.module.ts` — root module wiring (global throttler +
  `PermissionsGuard`, global exception filter).
- `src/common/` — guards, decorators (`@RequirePermission`,
  `@CurrentActor`, `@Public`), error model, `time/` (`workDate`,
  `ClockService`), `pagination/`.
- `src/modules/` — feature modules: access (`ScopeService`), auth,
  employees, offices, departments, schedules, attendance, leave,
  periods, audit (see `../doc/05-implementation-plan.md`).
- `src/database/` — global `PrismaService` over the Prisma 8 client.
- `prisma/contract.prisma` — hand-edited schema source of truth.
- `test/` — e2e specs (e.g. the M1 guard pipeline proof) and helpers.

## Rules worth knowing

- Config only through injected `ConfigService`; env vars are declared in
  `src/config/env.schema.ts` and validated fail-fast at boot.
- Errors use the standard body `{ statusCode, code, message, details? }`;
  throw `DomainException` for business rules.
- Auth: the access token is a Bearer header; the refresh token is an
  httpOnly cookie scoped to `/api/v1/auth` (set by login/refresh, cleared by
  logout) and never appears in a response body. Send cookies with requests
  (`credentials: 'include'` in the browser).
- Every non-public route must declare `@RequirePermission(...)` —
  `PermissionsGuard` fails closed otherwise. `ScopeService` decides whose
  data (self/team/all) separately from permission.
- All date math goes through `common/time` (`workDate`); no ad-hoc
  `new Date()` arithmetic in domain code.

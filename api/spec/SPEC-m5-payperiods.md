# Spec: M5 — Pay periods, export, audit endpoints — V1

## Objective

Ship M5 as a tested backend slice so HR can close a month, lock a pay period, and payroll can export a deterministic CSV of that period's attendance summary. The audit read endpoint lets HR verify what changed and when. The work is bounded to calendar-month periods, per-type leave breakdown columns in the export, and LF line endings with a trailing newline. Success is measured by the full test suite (unit + e2e) and a byte-exact fixture comparison on the export test.

## Tech Stack

- **Runtime:** Node 22 (Bun 1.2+)
- **Framework:** NestJS 12.7.1 (`@nestjs/platform-node` NodeAdapter)
- **ORM:** Prisma 8 contract-first + PostgreSQL (`@prisma/client`, `@prisma/orm-postgres`)
- **Validation:** Zod via `StandardSchemaValidationPipe`
- **Testing:** Vitest 5.1.2, Supertest for e2e, csv-stringify 6.9.0
- **Events:** `@nestjs/event-emitter` (in-process, idempotent handlers)
- **Scheduling:** `@nestjs/schedule` (cron, in-process)
- **Locking:** `pg_advisory_xact_lock` per-employee inside transactions

## Commands

```bash
# Build + type check
bun run build
bun run typecheck

# Unit + integration (VSit in-memory SQLite-ish)
bun run test

# E2E (Postgres test container)
bun run test:e2e

# Lint
bun run lint

# Seed demo data (idempotent)
bun run seed

# Contract emit + db init (additive, both dev and test)
bun run contract:emit
bun run db:init

# Dev server (hot reload)
bun run start:dev
```

## Project Structure

```
api/
  src/
    common/              ← cross-cutting (guards, decorators, errors, pipes, pagination, types, time)
    database/            ← PrismaModule + service
    modules/
      auth/              ← login/refresh
      access/            ← Role/Permission + ScopeService
      employees/         ← HR CRUD, deactivate
      offices/           ← timezone, name
      departments/       ← HR CRUD
      schedules/         ← shift templates, assignments, holidays
      attendance/        ← punches, attendance days, recompute, nightly reconcile
      leave/             ← types, requests, ledger, yearly grant
      periods/           ← M5: create/lock/unlock/export, summary
      audit/             ← AuditService write, read endpoint
      health/            ← GET /health/live, ready
    main.ts              ← app bootstrap
    app.module.ts        ← root imports + APP_GUARD/APP_FILTER
    config/env.schema.ts ← env validation
  test/
    e2e/
      periods.e2e-spec.ts   ← acceptance scenarios 10-12, CSV fixture, audit filters
    helpers/
      create-test-app.ts  ← fake clock, seeded org, login helpers
      test-database.ts    ← create/reset oas_test DB
  prisma/
    contract.prisma      ← PayPeriod, AuditLog, all models + enums
    contract.json
    contract.d.ts
  README.md
```

## Code Style

One real snippet (from `punch.service.ts`):

```ts
private async assertNotLocked(
  tx: DbTransaction,
  employeeId: string,
  workDate: string,
) {
  const day = await tx.orm.public.AttendanceDay.where({
    employeeId,
    workDate,
  }).first();
  if (day?.locked)
    throw conflict('DAY_LOCKED', 'Attendance for this date is locked.');
  const periods = await tx.orm.public.PayPeriod.all();
  const hit = periods.find(
    (pp) =>
      (pp.status === 'locked' || pp.status === 'exported') &&
      pp.startDate <= workDate &&
      pp.endDate >= workDate,
  );
  if (hit)
    throw conflict('DAY_LOCKED', 'Attendance for this date is locked.');
}
```

**Key conventions:**

- Import by full path with `.js` suffix (no barrel `index.ts` in `src/`)
- DTOs validated via `@Body({ schema })`; entities never returned directly
- All writes that touch >1 row, or that must write an audit entry, run in a single `prisma.db.transaction`
- Error envelope: `{ statusCode, code, message, details? }` — `details` is free-form for blockers/fixtures
- Controller is thin: parse/enrich from request → delegate to service → return result
- `@RequirePermission('period:export')` guards export; `@RequirePermission('audit:read')` guards audit reads
- No `new SomeService()` in feature code; always constructor injection
- Fixture/assertion data lives in `test/`; never in `src/`

## Testing Strategy

| Level               | Tool                                                                                     | Scope                                                                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Unit**            | Vitest                                                                                   | Domain functions (`period-range.ts`, `period-summary.ts`, `period-csv.ts`), service methods that don't hit DB, error codes |
| **Integration**     | Vitest + real test Postgres                                                              | Transactions, constraints, idempotency, overlap checks, audit write paths                                                  |
| **E2E**             | Vitest + Supertest                                                                       | HTTP flows, authorization matrix (roles × endpoints), deterministic export fixture                                         |
| **Coverage target** | ≥ 90% on `domain/` and `common/time`; ≥ 80% on services; all M5 endpoints covered by e2e |

**Test patterns:**

- Fake clock via `ClockService` override in `create-test-app.ts`; all datetime comparisons go through it
- e2e suites run against `oas_test` DB (port 5433); seed is idempotent; suites reset DB state via `resetTestDatabase` between runs
- Export fixture lives in `test/fixtures/period-export.csv`; test reads it with `fs.readFile` and asserts `res.text === fs.readFileSync(...)` byte for byte
- Each e2e test creates its own period or reuses the seeded one; no shared mutable state across tests beyond the seeded org

## Boundaries

- **Always:** Run tests before commits; follow naming conventions; validate inputs via Zod; every multi-row write is transactional
- **Ask first:** Adding a new permission; changing the CSV schema or column order; modifying the lock blocker list (e.g., adding "open session"); changing the period range validation (calendar-month vs arbitrary)
- **Never:** Commit secrets; edit vendor directories; remove failing tests without approval; serialize an entity directly in a response; use raw SQL outside `tx.sql`; bypass the `PrismaService` builder chain

## Success Criteria

- [ ] Period create rejects non-calendar-month ranges and overlaps, maps unique-violation to `PERIOD_OVERLAP` (409)
- [ ] Lock with blockers lists all `incomplete` days and `pending` leave overlapping the period; rejection body has `details.blockers` array
- [ ] Lock from `OPEN` → `LOCKED` emits `period.locked`; audit entry written; `AttendanceDay.locked` set for the period's date range (idempotent handler)
- [ ] Export from `LOCKED` marks period `EXPORTED`, sets `exportedAt`, writes audit entry `period.exported`; CSV matches `test/fixtures/period-export.csv` byte for byte; rows sorted by employee number
- [ ] Export while `EXPORTED` returns the same CSV rendering without changing state; `exportedAt` is never cleared
- [ ] Unlock only from `LOCKED` (409 `PERIOD_NOT_LOCKED` if called from `OPEN` or `EXPORTED`)
- [ ] Audit read endpoint (`GET /audit/logs`) filters by `actorId`, `entity`, `action`, `from`, `to`; paginated; 403 for non-HR
- [ ] Every write path into a locked period is either rejected or skips recompute; tests: punch, adjustment, nightly reconcile, leave approval listener
- [ ] Full suite: `bun run test` + `bun run test:e2e` + `bun run build` + `bun run lint` all green (baseline 96 unit / 64 e2e stays green)
- [ ] Payroll can read exports of locked periods; employee `GET /periods` 404 on `OPEN` periods

## Out of Scope (Deferred)

- Semi-monthly or custom-period cycles (V2: arbitrary non-overlapping ranges)
- XLSX or PDF export (stay CSV for MVP)
- Export of audit log entries
- Frontend component for period selection or payroll dashboard
- Dynamic RBAC / custom roles (already deferred to future module)
- Deleting periods or reopening exported ones
- Changing the leave-day-counting algorithm or holiday logic

## Open Questions (resolved per confirmed recommendations)

1. ✅ **Lock blocker list** includes `open_session` as a blocker alongside `incomplete` days and `pending` leave. The blocker check lives in `PeriodsService.lock` and is tested via the concurrency e2e (lock vs. punch).

2. ✅ **Leave guard for locked periods** is enabled: `leave.service.ts` → `decide` rejects with `PERIOD_LOCKED` (409) when the period status is `LOCKED` or `EXPORTED`. The re-download re-renders from current data path is documented as the fallback.

3. ✅ **Summary endpoint** shares `period:export` permission. `GET /periods/:id/summary` requires `@RequirePermission('period:export')` — same as export. The authorization matrix test references this shared permission for both endpoints.

4. ✅ **CSV `worked_hours`** always shows 2 decimal places. The formatter uses `.toFixed(2)` on the computed minutes/60 value before passing rows to `csv-stringify`, guaranteeing byte-exact fixture comparison.

---

**Note:** The spec now reflects the four confirmed choices. The remaining success criteria and boundaries are unchanged.

_This spec describes V1 of M5. Any change after ship will be a delta spec referencing this one._

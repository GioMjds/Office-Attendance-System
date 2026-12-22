# OAS — Implementation Plan (MVP)

**MVP target date: Friday, January 29, 2027** (backend, all MVP modules, authorization matrix, seeded demo, README).

## 1. Planning assumptions

- Start: **Wednesday, December 16, 2026**.
- Capacity: **~10–12 focused hours per week**, about 70 hours total. If your real capacity differs, scale the dates proportionally; the order and scope stay the same.
- Holiday buffer is built into M1 and M2 (Dec 24–25 and Jan 1 treated as off days).
- Each milestone ends with a **demo-able, tested slice**, never "half a module".
- Work is test-first for domain code and test-alongside for everything else.
- **Stack deviation (accepted in M1, see `docs/adr/ADR-002-prisma-postgres.md`):** Prisma 8 contract-first + PostgreSQL replaces TypeORM; Bun + `@nestjs/platform-node` replaces npm/Express; Vitest replaces Jest; Zod `StandardSchemaValidationPipe` replaces class-validator `ValidationPipe`. Milestone steps below read against these equivalents (e.g. "migration" = edit contract + `contract:emit` + `db:init`).

## Current status (updated 2026-12-20)

- **Done: M0, M1, M2, M3, M4, M5.** M2 shipped as `feat(m2): added auth, employees management, and audit skeleton`, followed by `test(m2): added tests and seed, moved departments to its own module`.
- **Implemented and verified:** Argon2 login with rotating refresh tokens (reuse revokes the token family), JWT strategy that reloads the employee and rejects deactivated accounts immediately, HR CRUD for employees/offices/departments (departments in their own module; offices still served by `EmployeesModule` — same move pending), manager-cycle validation, deactivate-instead-of-delete, scoped reads (self/team/all, out-of-scope reads return 404), audit rows for employee create/role/manager/status changes (written in the same transaction), seed script (`bun run seed`: Head Office + Administration/Operations + HR admin), and CI running lint/unit/e2e/build against Postgres.
- **Test evidence at M2 close:** 56 unit tests + 28 e2e tests passing (`bun run test`, `bun run test:e2e`, `bun run build`, `bun run lint`).
- **M3 implemented and verified:** schedules module (shift templates, assignments with per-employee lock + full no-overlap rule, holidays, attendance read API), attendance module (pure calculator + shift window, punch service with in-transaction recompute and idempotent replay, open-session rules, HR adjustments audited in-tx, nightly reconciliation cron, scoped reads, locked-period seam), fake clock in the e2e harness, and the extended seed (default day shift + demo employee + assignments, all idempotent). Shared error factories and edge schemas now live once in `common/errors` and `common/schemas`.
- **Test evidence at M3 close:** 79 unit tests + 45 e2e tests passing (`bun run test`, `bun run test:e2e`, `bun run build`, `bun run lint`).
- **M4 implemented and verified:** leave module (leave types HR CRUD, self-service requests, manager/HR/super_admin decide evaluated at decision time, cancel with reversal restoring balance, balance = ledger sum with per-type breakdown, yearly allowance grant + daily-midnight cron, `on_leave` attendance seam via post-commit events/listener, extended seed). Contract corrections landed first (`LeaveRequest` dates as `Date`, duplicate `LeaveType.defaultAllowance` removed, `LeaveType.isPaid` added), emitted and applied to both dev and test DBs. The `SUPER_ADMIN` role was also wired minimally before M4 (all permissions + `all` scope, seeded `admin@oas.local`, only a super admin may grant/revoke it; dynamic RBAC deferred to a future module).
- **Test evidence at M4 close:** 96 unit tests + 64 e2e tests passing (`bun run test`, `bun run test:e2e`, `bun run build`, `bun run lint`); `bun run seed` run twice is idempotent.
- **M5 implemented and verified:** periods module (calendar-month pay periods, lock with full blocker list, unlock from LOCKED only, EXPORTED terminal), immutability guards on the punch/adjustment/leave write paths, CSV export matching the golden fixture byte for byte plus the summary endpoint, and the HR-only audit read endpoint. No contract change was needed (`PayPeriod`/`AuditLog` already existed). Implementation notes in section 8.
- **Test evidence at M5 close:** 96 unit tests + 81 e2e tests passing (`bun run test`, `bun run test:e2e`, `bun run build`, `bun run lint`).
- **M6 implemented and verified:** authorization matrix (384 tests incl. swagger-route completeness), full-month scenario test (seeded company through punches/leave/nightly/lock/export with a byte-exact hand-computed CSV), demo-company seed, Swagger polish (tags, bearer scheme, common error responses, operation summaries/examples), root README, ADRs for D-1…D-8 (ADR-003…ADR-010). The end-of-M4 frontend decision is recorded in ADR-009 (Vite + React + TanStack Router in `web/`, pulled forward from P2.6). **MVP exit review passed 2026-12-20 (section 9) — the Phase 2 gate is green.**
- **Test evidence at M6 close:** 96 unit tests + 468 e2e tests passing (`bun run test`, `bun run test:e2e`, `bun run build`, `bun run lint`); `bun run seed` run three times against the dev DB is idempotent (15 employees, 14 assignments, no duplicate accruals).
- **Next: Phase 2 — P2.1 Corrections (employee-initiated)** per `06-roadmap-phase-2.md` §3.

## 2. Timeline at a glance

| Milestone   | Scope                                        | Dates                   | Est. hours |
| ----------- | -------------------------------------------- | ----------------------- | ---------- |
| **M0** ✅   | Project setup and tooling                    | Wed Dec 16 – Fri Dec 18 | 5          |
| **M1** ✅   | Foundations: config, database, time, access  | Mon Dec 21 – Wed Dec 30 | 14         |
| **M2** ✅   | Auth, employees, audit skeleton              | Thu Dec 31 – Wed Jan 6  | 12         |
| **M3** ✅   | Schedules and attendance                     | Thu Jan 7 – Thu Jan 14  | 14         |
| **M4** ✅   | Leave                                        | Fri Jan 15 – Thu Jan 21 | 12         |
| **M5** ✅   | Pay periods, export, audit endpoints         | Fri Jan 22 – Wed Jan 27 | 9          |
| **M6** ✅   | Hardening, authz matrix, scenario test, docs | Thu Jan 28 – Fri Jan 29 | 6          |
| **Gate** ✅ | MVP exit review, go/no-go for Phase 2        | Fri Jan 29              | —          |

Weekly checkpoint (15 minutes, Fridays): what is done, what slipped, what to cut (see section 12).

---

## 3. M0 — Project setup (Dec 16 – Dec 18)

**Goal:** an empty but professional skeleton that runs, lints, tests, and talks to Postgres.

Steps:

1. Create the project (PowerShell, e.g. under `D:\dev`):

   ```powershell
   cd D:\dev
   npm i -g @nestjs/cli
   nest new oas-api --strict --package-manager npm
   cd oas-api
   git init
   ```

2. Install dependencies from `04-libraries.md`.
3. Add `docker-compose.yml` with two Postgres services, dev (port 5432) and test (port 5433):

   ```yaml
   services:
     db:
       image: postgres:16
       environment:
         POSTGRES_USER: oas
         POSTGRES_PASSWORD: oas
         POSTGRES_DB: oas
       ports: ["5432:5432"]
       volumes: [db_data:/var/lib/postgresql/data]
     db_test:
       image: postgres:16
       environment:
         POSTGRES_USER: oas
         POSTGRES_PASSWORD: oas
         POSTGRES_DB: oas_test
       ports: ["5433:5432"]
   volumes:
     db_data:
   ```

4. Add `.env.example` (never commit `.env`): `DATABASE_URL`, `TEST_DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_TTL`, `JWT_REFRESH_TTL`, `APP_TIMEZONE_DEFAULT`.
5. Set up ESLint + Prettier rules, Husky + lint-staged pre-commit.
6. Add GitHub Actions workflow: install, lint, unit tests (e2e is added in M2 with the Postgres service container).
7. Create `docs/` and copy these six documents into it; create `docs/adr/` and write ADR-001 (modular monolith) and ADR-002 (TypeORM + Postgres).

**Done when:** `docker compose up -d`, `npm run start:dev`, `npm test`, and `npm run lint` all succeed from a fresh clone, and the first commit and CI run are green.

---

## 4. M1 — Foundations (Dec 21 – Dec 30)

**Goal:** the cross-cutting pieces every later module depends on.

Steps:

1. **Config module**: typed config class, environment validated at startup with `class-validator`; the app refuses to boot on bad config.
2. **Database setup**: TypeORM data source, `synchronize: false`, scripts `migration:generate`, `migration:run`, `migration:revert`, a test-database bootstrap helper.
3. **Global pipeline** in `main.ts`: `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`), helmet, `/api/v1` prefix, Swagger at `/docs`.
4. **Error model**: `DomainException` base class with a stable `code`; exception filter mapping to the standard error body (`{ statusCode, code, message, details? }`).
5. **`GET /health`** including a database ping.
6. **`common/time`** (test-first):
   - `ClockService` (injectable `now()`).
   - `workDate(timestampUtc, officeTz, shift)`, including overnight shifts.
   - Tests: normal day, overnight, midnight boundary, timezone offset boundary, DST zone (use a DST timezone in tests even if your office has none).
7. **`access` module**:
   - `Role` enum, `Permission` union type, role → permissions map (see `02-functional-specs.md` section 2).
   - `@RequirePermission()` decorator and `PermissionsGuard`.
   - `ScopeService.forActor(actor)` returning `{ kind: 'self' | 'team' | 'all', actorId }`, with unit tests for each role.
   - `@CurrentActor()` param decorator.
8. **Pagination helper** with a capped `limit`.

**Done when:** a throwaway test controller proves the guard allows/denies by permission, `workDate` and `ScopeService` have full unit tests, the migration pipeline works, and CI is green.

**Watch out:** don't build employees or auth here. `ScopeService` returns only a descriptor and has no database dependency; repositories apply it later.

---

## 5. M2 — Auth, employees, audit skeleton (Dec 31 – Jan 6)

**Goal:** real users can log in, and HR can manage people, with every sensitive change audited.

Steps:

1. **Entities and migration**: `Office`, `Department`, `Employee`, `RefreshToken`.
2. **`audit` module (skeleton)**: `AuditLog` entity; `AuditService.record(manager, { actor, action, entity, entityId, before, after })` that takes the caller's transaction manager so the entry commits atomically with the change.
3. **`employees` module**:
   - HR CRUD for offices, departments, employees.
   - Manager assignment with validation: not self, no cycles.
   - Deactivate instead of delete.
   - Audit entries for role, manager, and status changes.
   - Read endpoints apply `ScopeService` (self / team / all).
4. **`auth` module**:
   - Login (Argon2 verify), access token (15 min), refresh token (7 days) stored hashed, rotation on refresh, logout revocation.
   - `JwtStrategy` loads the employee and rejects deactivated accounts.
   - Throttle the login route.
5. **Seed script**: one HR admin, one office with timezone, two departments.
6. **E2E setup**: Jest e2e config against the test database; add the Postgres service container to CI.
7. **Tests**:
   - Unit: manager-cycle detection.
   - E2E: login, refresh rotation (old token rejected), deactivated login rejected, HR-only endpoints rejected for others, manager sees only direct reports.

**Done when:** HR can create a manager and employees and assign managers; an employee sees only themselves; a manager sees only their team; audit rows exist for role/manager changes.

**Status: ✅ Done (2026-12-18).** All "done when" criteria verified by e2e (employee=self-only 404s, manager=team-only, audit rows for role/manager/status). Implementation notes that differ from the literal steps above:

- Refresh token is a JWT signed with `JWT_REFRESH_SECRET` (unique `jti` claim) whose SHA-256 hash is stored in `RefreshToken.tokenHash`; rotation revokes the old row in the same transaction, and reuse of a spent token revokes the employee's whole token family (`401 REFRESH_TOKEN_REUSED`).
- `JwtStrategy` reloads the employee on every request and rejects `inactive` accounts immediately — stricter than FR-AUTH-5's "stops at next refresh".
- Deactivation revokes refresh tokens inside the employees transaction; access tokens die via the strategy check. No `DELETE` endpoints anywhere.
- Out-of-scope employee reads return `404 EMPLOYEE_NOT_FOUND`; invalid references in request bodies and manager-cycle rule breaks return `422` with stable codes (`SELF_MANAGER`, `MANAGER_CYCLE`, …).
- Departments live in their own module (`src/modules/departments/`). Offices still follow the older pattern (routes served by `EmployeesModule`/`EmployeesService`) — moving them is a small follow-up mirroring the departments refactor.
- Not in M2 (by design): the audit **read** endpoint (M5, section 8 step 7).

---

## 6. M3 — Schedules and attendance (Jan 7 – Jan 14)

**Goal:** the heart of the system: clock in/out with correct derived daily records.

### Part A — Schedules (≈ 3 hours)

1. Entities: `ShiftTemplate`, `ScheduleAssignment`, `Holiday`; migration.
2. HR endpoints for each; assignment overlap rejected (transactional check or exclusion constraint).
3. A read service exposing "shift for employee on date" and "is holiday" to other modules.

### Part B — Calculator first (≈ 4 hours)

Write `attendance/domain/attendance-calculator.ts` **test-first**. Input: sessions, shift snapshot, holiday flag, leave flag, "now", cutoff. Output: first_in, last_out, worked_minutes, late_minutes, status.

Required test cases:

- On time, within grace, late by 1 minute past grace
- Overnight shift
- Multiple sessions in a day
- Open session before and after the cutoff
- No punches before and after the cutoff
- Holiday with and without punches
- Approved leave with and without punches
- Punch before shift start (early arrival)
- Timezone boundary around midnight

### Part C — Punching (≈ 5 hours)

1. Entities: `Punch`, `AttendanceDay`; migration with unique constraints on `(employee_id, idempotency_key)` and `(employee_id, work_date)`.
2. `PunchService.clockIn/clockOut`:
   - One transaction per request.
   - Take a per-employee `pg_advisory_xact_lock` first so concurrent requests cannot both pass the "no open session" check.
   - Idempotency: if the key already exists, return the original result.
   - Reject clock-in with an open session; reject clock-out without one.
   - Reject writes into locked days (the lock arrives in M5; keep the check in place from now).
3. Emit `punch.recorded`; the handler loads the day's punches and shift and upserts `AttendanceDay` through the calculator.
4. HR adjustment endpoint: adds a punch with `source = adjustment`, mandatory reason, audit entry, emits `adjustment.recorded`.
5. Nightly job (`@nestjs/schedule`): for each scheduled employee whose shift ended plus cutoff, mark `absent` or `incomplete`. Uses `ClockService`; idempotent.
6. Read endpoints for days, scoped through `ScopeService`.

### Part D — Tests (≈ 2 hours)

- Integration: double submit with the same key, concurrent clock-ins (fire in parallel, expect exactly one success), recompute idempotency.
- E2E: acceptance scenarios 1–4 and 7 from the spec.

**Done when:** a seeded employee can clock in/out via the API, the day status is correct for the scenarios above, and parallel requests cannot create duplicate sessions.

---

## 7. M4 — Leave (Jan 15 – Jan 21)

**Goal:** leave request → approval → ledger → attendance impact, with balances always right.

Steps:

1. Entities: `LeaveType`, `LeaveRequest`, `LeaveLedger`; migration.
2. **Pure domain code** (test-first):
   - `countLeaveDays(start, end, workingDays, holidays)`.
   - Overlap check helper.
   - Balance = sum of ledger entries.
3. HR endpoints for leave types.
4. `LeaveService`:
   - `request`: validate dates, count days, check overlap and balance, create `PENDING`.
   - `decide` (approve/reject): eligibility checked **at decision time** (actor is the employee's current manager, or HR when no manager; never the requester). On approve, in one transaction: update status, write negative ledger entry, write audit entry.
   - `cancel`: pending (owner), or approved before start (owner or HR) with a reversing ledger entry.
   - Emit `leave.approved` / `leave.cancelled`; the attendance handler recomputes affected days.
5. Balance endpoint per employee and type.
6. Yearly allowance grant job: idempotent per employee, type, and year.
7. Tests:
   - Unit: day counting across weekends and holidays, overlap edge cases (touching ranges).
   - E2E: spec scenarios 5, 6, 8, and 9 (including manager transfer while a request is pending).
   - Integration: concurrent approve and cancel on the same request ends in a consistent state.

**Decision point (end of M4):** choose the frontend framework.

**Done when:** the full leave lifecycle works, balances match the ledger, approved leave shows as `on_leave` in attendance, and out-of-scope decisions are rejected.

**Status: ✅ Done (2026-12-19).** Full leave lifecycle verified by e2e (scenarios 5, 6, 8, 9 including manager transfer while pending, approve-time balance recheck, concurrent approve-vs-cancel ending in one consistent state, yearly grant idempotency). Implementation notes that differ from / clarify the literal steps above:

- The contract already defined all three models — no new migration for leave itself. Pre-coding contract corrections: `LeaveRequest.startDate/endDate` as `Date` (not `DateTime`), removed duplicate unused `LeaveType.defaultAllowance`, added `LeaveType.isPaid`. Emitted (`contract:emit`) and applied via `db:init` to both dev and test DBs (additive ops: `isPaid` column, widened role check including `SUPER_ADMIN`, leave-request index; the superseded narrower role check was dropped manually on both DBs because `db:init` is additive-only).
- Requests are self-service only (actor = requester, no create-on-behalf). `reason` is mandatory for the `employee` role, optional for manager/HR/super_admin self-requests.
- Decide eligibility is evaluated **at decision time** against the requester's _current_ manager, or HR/super_admin (either may decide any employee); self-approval is rejected for everyone including HR/super_admin (BR-8). Ineligible decider → `403 FORBIDDEN_LEAVE_DECISION`; out-of-scope reads → `404` (existence hidden).
- Approve re-checks the balance **inside** the transaction (a pending request does not reserve balance — two pendings can both pass at request time, only the first approval deducts); status + ledger + audit commit atomically under employee-row → request-row lock order. Cancelling a pending request writes no ledger entry and emits no event; cancelling approved leave before its start writes a reversal entry (balance restored immediately) and emits `leave.cancelled`; cancelling approved leave that already started → `422 CANCELLATION_OUT_OF_SCOPE`.
- Attendance seam: `isOnLeave` is resolved inside `recomputeDay` by querying approved `LeaveRequest` rows (calculator precedence holiday > on_leave unchanged, e2e-verified). The `leave.approved`/`leave.cancelled` listener recomputes only due days (≤ office-local today, locked days skipped); future days materialize via nightly reconciliation or punches.
- Yearly grant: daily-midnight cron plus `POST /leave/grants/yearly`, idempotent per (employee, type, year) via a pre-check backed by the contract's partial-unique grant-once index (full allowance regardless of hire date in MVP). The seed grants Vacation (15) + Sick Leave (10) current-year accruals to the HR admin and demo employee.
- `SUPER_ADMIN` was wired minimally before M4 (see Current status): all permissions + `all` scope, seeded `admin@oas.local`, grant/revoke restricted to super admins (`403 SUPER_ADMIN_ROLE_REQUIRED`). Dynamic role/permission management (custom roles, per-role permission sets, last-super-admin protection) is deferred to a future RBAC module — not M4 scope.
- **Decision point (end of M4) still open:** the frontend framework choice is not yet recorded — record it (even if "defer") before or alongside the M4 commit.

---

## 8. M5 — Pay periods, export, audit endpoints (Jan 22 – Jan 27)

**Goal:** month-end close: lock, export, prove immutability.

Steps:

1. Entity `PayPeriod`; migration; non-overlap rule.
2. `PeriodService.lock`:
   - Collect blockers: `incomplete` days, pending leave overlapping the period. If any, reject with the list.
   - Otherwise set `LOCKED`, emit `period.locked` (attendance marks days `locked`), write an audit entry.
3. `PeriodService.unlock` (HR only): reverse the lock, emit `period.unlocked`, audit entry.
4. Enforce immutability: `PunchService` and the adjustment path reject writes whose work date falls in a locked period.
5. Monthly summary query: per employee, scheduled days, present, late, absent, leave days by type, worked hours.
6. CSV export via `csv-stringify`; mark the period `EXPORTED` on first export; Payroll role can read exports of locked periods only.
7. Audit read endpoint with filters (actor, entity, date range), HR only.
8. Tests: scenario 10, 11, and the export fixture comparison (scenario 12).

**Done when:** a period with blockers cannot be locked, a locked period rejects every write path, and the exported CSV matches the expected fixture byte for byte.

**Status: ✅ Done (2026-12-20).** Month-end close verified by e2e (spec scenarios 10–12 plus the lock/unlock/immutability/race flows and the audit read). Implementation notes that differ from / clarify the literal steps above:

- No migration and no contract change were needed: `PayPeriod` and `AuditLog` already existed in the contract, and all M5 permissions already existed. Periods are calendar months only, non-overlapping; payroll sees `LOCKED`/`EXPORTED` periods only (`404` on `OPEN`, existence hidden), employees hold no period access.
- Lock collects **all** blockers before rejecting (`409 PERIOD_HAS_BLOCKERS`): `incomplete_day`, `pending_leave` overlapping the period, and `open_session` (the employee's latest punch is still `in`). `AttendanceDay.locked` is owned by the attendance `period.locked`/`period.unlocked` event listener (post-commit), not written by `PeriodsService` — the listener is idempotent, so manual lock-vs-punch serialization is deferred to M6 hardening.
- Unlock runs only from `LOCKED` (`OPEN`/`EXPORTED` → `409 PERIOD_NOT_LOCKED`); `EXPORTED` is terminal and `exportedAt` is never cleared.
- Immutability is enforced on every write path: punches/adjustments → `409 DAY_LOCKED`; leave `decide`/`cancel` whose stored dates overlap a `LOCKED`/`EXPORTED` period → `409 PERIOD_LOCKED`.
- Export (`POST /periods/:id/export`, `period:export`) renders via `csv-stringify/sync` (`stringify`, LF endings, trailing newline, `worked_hours` at 2 dp, one slug column per leave type, rows sorted by employee number) against the golden fixture `test/fixtures/period-export.csv`, byte for byte. First export flips `LOCKED → EXPORTED` with `exportedAt` + audit `period.exported` in one transaction; from `OPEN`, HR gets `409 PERIOD_NOT_LOCKED` and payroll `404`; re-export while `EXPORTED` re-renders identical bytes with no state or audit change. `GET /periods/:id/summary` shares the permission (HR may preview `OPEN`; payroll `404` on `OPEN`).
- Audit read (`GET /audit/logs`, `audit:read` — HR/super_admin only; employee/manager/payroll `403`, no per-role filtering) supports `actorId`/`entity`/`action`/`from`/`to` filters (inclusive UTC day bounds, `from <= to` validated), newest first, in the standard pagination envelope.
- Tests: `test/periods.e2e-spec.ts` (16 scenarios; one period month per scenario because the suite shares one database, and the `Vacation` leave type is find-or-create). Gotcha found at M5 boot: an injected class imported with `import type` (the first `PrismaService` wiring in `AuditService`) erases the runtime token Nest DI needs — always value-import constructor-injected classes.

---

## 9. M6 — Hardening and documentation (Jan 28 – Jan 29)

Steps:

1. **Authorization matrix test**: table-driven e2e that loops roles × endpoints × {self, report, stranger} and asserts the expected status. Generated from a single declarative table so adding an endpoint forces adding its row.
2. **Scenario test**: a full seeded month (HR, 2 managers, ~10 employees, 2 shifts including overnight) exercising punches, leave, nightly jobs, lock, and export.
3. **Seed command** producing the demo dataset.
4. **Swagger polish**: tags, descriptions, example payloads, error codes documented.
5. **README**: purpose, architecture diagram, setup in 5 commands, demo credentials, test commands, link to docs and ADRs.
6. **ADRs** for decisions D-1 to D-8.
7. Tag `v0.1.0`.

**Status: ✅ Done (2026-12-20).** Implementation notes:

- **Authorization matrix** (`test/authorization-matrix.e2e-spec.ts`, 384 tests): one declarative table generates persona × route cells for every registered route (employee/manager × self/report/stranger, hr, payroll, super_admin, plus anonymous for public routes). A completeness test enumerates routes from the live Swagger document, so adding an endpoint without a matrix row fails the suite. Findings encoded as expectations: guard-denied = `403 PERMISSION_DENIED`; payroll has no `leave:read`, so leave reads are 403 for payroll (not scope-hidden 404); scoped lists answer filtered 200s; decide by a stranger manager = `403 FORBIDDEN_LEAVE_DECISION` while manager-cancel of a stranger's request = scope-hidden 404. Tokens are minted by a new test helper (`mintAccessToken`) to stay inside the 5/min login throttle.
- **Scenario test** (`test/full-month-scenario.e2e-spec.ts`): HR + 2 managers + payroll + 10 employees (8 day shift, 2 overnight Mon–Thu) run Feb 2026 through the real API — HR-created shifts/holiday, manager-approved leave (2 vacation, 1 sick, 3 vacation days), ~340 clock-in/out punches against a fake clock, daily simulated nightly reconciliation, period lock, payroll export. Expected summary numbers and the CSV are hand-computed literals, asserted exactly (incl. byte-for-byte export). The suite runs with an opt-in raised default throttler limit in the test harness (options-token override in `createTestApp`) because the punch loop exceeds the per-route 60/min production limit; production config and other suites are untouched.
- **Seed** (`bun run seed`) now builds the demo company: payroll, Maya/Marco managers, EMP-001…010 (009/010 on the new night shift), grants for all 13 staff accounts. Verified idempotent over three runs against the dev DB (15 employees, 14 assignments, 28 accrual rows, no duplicates).
- **Swagger polish:** controller tags, named `access-token` bearer scheme, class-level common error responses (`common/swagger/api-common-errors.decorator.ts`), operation summaries/descriptions and login request/response examples on key endpoints, and an auth/error/pagination catalogue in the OpenAPI description. Also fixed a pre-existing bug found while verifying: `main.ts` handed `DocumentBuilder` output (with `paths: {}`) to `SwaggerModule.setup()`, which serves it verbatim — `/docs` had rendered **no operations** since M1. It now passes a `createDocument` factory.
- **README** (repo root): purpose, architecture diagram, 5-command setup, demo-credential table, test commands, links to all docs and ADRs. **ADRs:** ADR-003…ADR-010 record D-1…D-8; ADR-009 also records the frontend choice (Vite + React + TanStack Router), closing the end-of-M4 decision point.

**MVP exit review (2026-12-20, §10) — passed.** Against `01-project-context.md` §7: (1) seeded demo company runs a full month in the scenario test ✅; (2) monthly CSV matches hand-computed values byte-for-byte ✅; (3) authorization matrix passes ✅; (4) double-submit clock-in never duplicates (M3 suite) ✅; (5) locked period rejects every write path (M5 suite + scenario post-lock punch) ✅; (6) calculator tests cover overnight/grace/holiday/leave/missing clock-out/timezones (M1/M3 unit suites) ✅; (7) clean-machine start from the README alone (5-command setup; seed/db:init exercised this session) ✅. Tag `v0.1.0` applied. **Phase 2 gate is green: P2.1 Corrections may start.**

---

## 10. MVP exit review (Friday, Jan 29)

Check every item from the success criteria in `01-project-context.md` section 7. Anything unmet becomes the first task of the next phase or extends the MVP; **Phase 2 does not start until the MVP is green.**

---

## 11. Definition of done (every module)

- [ ] Migration included and reversible
- [ ] DTOs validated, entities never returned directly
- [ ] Permission decorator and scope applied on every endpoint
- [ ] Domain rules in pure code with unit tests
- [ ] Integration test for each write path with constraints or concurrency
- [ ] E2E tests for the main flow and authorization cases
- [ ] Audit entries where the spec requires them
- [ ] Swagger annotations and stable error codes
- [ ] README or docs updated; CI green

## 12. If you fall behind: the cut list

Cut in this order, each item replaced by the simpler alternative:

| Order | Cut                        | Simpler alternative                          |
| ----- | -------------------------- | -------------------------------------------- |
| 1     | Refresh-token rotation     | Single access token with a longer TTL (1 h)  |
| 2     | Yearly allowance grant job | Seed allowances; document the job as Phase 2 |
| 3     | Team summary endpoint      | Export only                                  |
| 4     | Module boundary lint rule  | Rely on review and the written rules         |
| 5     | Nightly reconciliation job | Recompute on demand only                     |
| 6     | Husky pre-commit           | CI only                                      |

**Never cut:** calculator tests, idempotent punching with locking, the authorization matrix, period immutability, and decision-time approval eligibility. These are the project's reason to exist.

## 13. Risk checkpoints

| When      | Question                                         | If "no"                          |
| --------- | ------------------------------------------------ | -------------------------------- |
| End of M1 | Are `workDate` and `ScopeService` fully tested?  | Stop; do not start M2            |
| Mid M3    | Is the calculator green on all listed cases?     | Fix before writing endpoints     |
| End of M3 | Do parallel clock-ins yield exactly one session? | Fix locking before leave         |
| End of M4 | Are balances provably the ledger sum?            | Fix before periods               |
| End of M5 | Does any write path bypass the lock?             | Add the missing guard and a test |

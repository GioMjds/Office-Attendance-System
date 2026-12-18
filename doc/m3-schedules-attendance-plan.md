# M3 — Schedules and attendance: detailed implementation plan

Implements `05-implementation-plan.md` §6 in full. Intent:
`doc/intent/schedules-attendance.md` (confirmed 2026-12-18).

**Done when:** a seeded employee can clock in/out via the API with correct
derived day status; scenarios 1–4 + 7 pass; parallel clock-ins yield exactly
one session; recompute is idempotent. Quality gates (§13 of the plan) beat the
Jan 7–14 box.

---

## 0. Verified starting point (2026-12-18, read from the repo)

| Fact                                                                                                                                                                                                                                                                         | Evidence                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `schedules` / `attendance` are empty stubs (service + controller, no routes)                                                                                                                                                                                                 | `api/src/modules/schedules/`, `attendance/`                                 |
| Contract already defines `ShiftTemplate`, `ScheduleAssignment`, `Holiday`, `Punch`, `AttendanceDay` with the needed constraints (unique `(employee, idempotency_key)`, unique `(employee, work_date)`, adjustment-requires-reason check, one-open-assignment partial unique) | `api/prisma/contract.prisma`                                                |
| `workDate()` (incl. overnight + daytime-gap fallback) and `ClockService.now()` exist and are tested                                                                                                                                                                          | `api/src/common/time/`                                                      |
| Permissions already exist: `attendance:punch`, `attendance:read`, `attendance:adjust`, `schedules:manage`                                                                                                                                                                    | `api/src/common/types/permissions.ts`                                       |
| `ScopeService.forActor` → self/team/all; out-of-scope employee reads return `404` (scenario 7 pattern)                                                                                                                                                                       | `api/src/modules/access/scope.service.ts`, `employees.service.ts:isVisible` |
| `AuditService.record(tx, …)` writes in the caller's transaction                                                                                                                                                                                                              | `api/src/modules/audit/audit.service.ts`                                    |
| `tx…forUpdate()` row-lock pattern is in use; `db.raw.sql` plan builder exists (health indicator)                                                                                                                                                                             | `employees.service.ts`, `health/database.health-indicator.ts`               |
| `ScheduleModule` + `EventEmitterModule` registered once in `app.module.ts`; no `@Cron`/`emitAsync` usage exists yet in `src/`                                                                                                                                                | `api/src/app.module.ts`                                                     |
| E2E harness: `createTestApp()` + `seedPeople()` (Asia/Manila office), `resetTestDatabase()` truncates all M3 tables                                                                                                                                                          | `api/test/helpers/`                                                         |

**Consequences:** M3 is behavior-only. No contract change is expected (cutoff
lives in env config, §5). The only schema-adjacent verification is Phase 0.

Module conventions to follow (from departments/employees, the reference
modules): Zod schema beside the code bound via `@Body({ schema })` /
`@Query({ schema })`; thin controllers; `DomainException` with stable codes;
`isUniqueViolation` → `409` via a `conflictOr` helper; responses mapped through
Zod response schemas; `resolvePagination`/`paginatedResult`; no `DELETE`
endpoints (deactivate via `active: false`).

---

## 1. Locked decisions (from the intent)

1. **Full §6 scope.** Calculator tests and idempotent locked punching are
   never cut; the nightly job is the only item that may slip to after the
   demo slice (cut list #5), and only past its mid-M3 gate.
2. **Server time only.** Employee clock-in/out take `{ idempotencyKey }` and
   nothing else; `occurredAt = ClockService.now()`. Only HR adjustment carries
   an explicit `occurredAt` (+ mandatory `reason`, audited).
3. **Unscheduled clock-in is rejected** `422 NO_SCHEDULE_FOR_DATE` when no
   assignment covers the computed work date or the weekday ∉ `workingDays`.
   Holiday on a working weekday = still scheduled. Clock-out reuses the open
   session's stored `workDate` (per `work-date.ts` header comment).
4. **Cutoff is global config:** `ATTENDANCE_CUTOFF_MINUTES` (env, default
   `120`), read via `ConfigService`. Not a shift column (contract has none).
5. **Leave/lock are seams in M3.** The calculator accepts `isOnLeave`; the
   service passes `false` until M4 wires the approved-leave query + event.
   The locked check is real from day one: reject when `AttendanceDay.locked`
   **or** a `PayPeriod` in `locked`/`exported` covers the work date (M5 sets
   both). No period lock/unlock endpoints in M3.
6. **API only.** No `web/` work (framework decision at end of M4).

---

## 2. File plan

```
api/src/modules/schedules/
  schedules.module.ts        imports AccessModule; exports SchedulesService
  schedules.controller.ts    templates + assignments + holidays routes
  schedules.service.ts       CRUD + read-resolution API for attendance (§3.3)
  schedules.schema.ts        Zod inputs/outputs
  domain/range-overlap.ts    pure: rangesOverlap(from,to,from,to) — null end = ∞
  domain/range-overlap.spec.ts

api/src/modules/attendance/
  attendance.module.ts       imports AccessModule, AuditModule, SchedulesModule
  attendance.controller.ts   clock-in/out, adjustments, day/punch reads
  attendance.service.ts      reads (scoped) + recomputeDay(tx,…) + nightly logic
  punch.service.ts           clockIn / clockOut / adjust (§4 flow)
  nightly.service.ts         @Cron trigger → attendance.reconcileDueDays(now)
  attendance.schema.ts
  attendance.events.ts       PunchRecordedPayload / AdjustmentRecordedPayload
  domain/attendance-calculator.ts      pure, test-first (§5)
  domain/attendance-calculator.spec.ts
  domain/shift-window.ts               pure window/cutoff instants (luxon)
  domain/shift-window.spec.ts

api/src/config/env.schema.ts env: + ATTENDANCE_CUTOFF_MINUTES (coerce int ≥ 0, default 120)
api/.env.example             + ATTENDANCE_CUTOFF_MINUTES=120
api/src/database/seed.ts     + default shift template, demo employee + assignment (§7)
api/test/helpers/create-test-app.ts  + fake-clock override option (§6.1)
api/test/attendance.e2e-spec.ts      scenarios 1–4, 7 + concurrency + nightly
api/test/schedules.e2e-spec.ts       CRUD, overlap, permissions
```

No changes to `app.module.ts` (both modules already registered), permissions,
or the contract — unless the Phase 0 spike finds a gap.

---

## 3. Phase 1 — Schedules (≈3h)

### 3.1 Endpoints (all `schedules:manage`, HR-only surface; prefix `/api/v1` from `main.ts`)

| Method & route                         | Body / query                                                                                  | Success         | Errors                                                                                                                                                |
| -------------------------------------- | --------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /schedules/shift-templates`       | pagination                                                                                    | `200` paginated | —                                                                                                                                                     |
| `GET /schedules/shift-templates/:id`   |                                                                                               | `200`           | `404 SHIFT_TEMPLATE_NOT_FOUND`                                                                                                                        |
| `POST /schedules/shift-templates`      | `{name, startTime, endTime, crossesMidnight, graceMinutes, breakMinutes, workingDays}`        | `201`           | `409 SHIFT_TEMPLATE_NAME_TAKEN`                                                                                                                       |
| `PATCH /schedules/shift-templates/:id` | partial (incl. `active:false` to retire)                                                      | `200`           | `404`, `409` as above                                                                                                                                 |
| `GET /schedules/assignments`           | `?employeeId&activeOnly` + pagination                                                         | `200` paginated | —                                                                                                                                                     |
| `GET /schedules/assignments/:id`       |                                                                                               | `200`           | `404 SCHEDULE_ASSIGNMENT_NOT_FOUND`                                                                                                                   |
| `POST /schedules/assignments`          | `{employeeId, shiftTemplateId, effectiveFrom, effectiveTo?}`                                  | `201`           | `422 EMPLOYEE_NOT_FOUND` / `422 SHIFT_TEMPLATE_NOT_FOUND` (bad refs in body, employees pattern), `422 SCHEDULE_OVERLAP`, `422 SCHEDULE_RANGE_INVALID` |
| `PATCH /schedules/assignments/:id`     | `{shiftTemplateId?, effectiveFrom?, effectiveTo?}` (setting `effectiveTo` ends an assignment) | `200`           | as above; overlap check excludes self                                                                                                                 |
| `GET /schedules/holidays`              | `?officeId` + pagination                                                                      | `200` paginated | —                                                                                                                                                     |
| `POST /schedules/holidays`             | `{officeId, date, name}`                                                                      | `201`           | `422 OFFICE_NOT_FOUND`, `409 HOLIDAY_DATE_TAKEN`                                                                                                      |
| `PATCH /schedules/holidays/:id`        | `{date?, name?}`                                                                              | `200`           | `404 HOLIDAY_NOT_FOUND`, `409`                                                                                                                        |

Schema rules: `startTime`/`endTime` match `/^([01]\d|2[0-3]):[0-5]\d$/`;
`crossesMidnight` consistency (end < start iff crosses) enforced in Zod
refine _and_ by the DB check; `workingDays` = non-empty subset of 1–7 (ISO,
Mon=1); `graceMinutes`/`breakMinutes` ≥ 0 ints; dates `^\d{4}-\d{2}-\d{2}$`.

### 3.2 Overlap rule (FR-SCH-2)

Inclusive ranges; `effectiveTo = null` is +∞. Overlap iff
`a.from ≤ b.to && b.from ≤ a.to` (pure helper, unit-tested incl. touching
ranges: `…Jan 10` + `Jan 11…` OK, `…Jan 10` + `Jan 10…` overlap).

The DB partial-unique index (`schedule_one_open_per_employee`) only guards two
open assignments — it does **not** catch closed-vs-open overlaps. Therefore:
create/update runs inside a transaction that first takes the **per-employee
advisory lock** (§4.1, same helper), re-reads the employee's assignments,
applies `rangesOverlap`, then writes. A unique-violation from the index is
still mapped to `409 SCHEDULE_OVERLAP` as a backstop.

### 3.3 Read API consumed by attendance (exported from `SchedulesModule`)

```ts
resolveSchedule(tx | db, employeeId, workDate): Promise<ResolvedSchedule | null>
// → { shiftTemplateId, name, startTime, endTime, crossesMidnight, graceMinutes,
//     breakMinutes, workingDays, officeId, timezone }  (assignment covering workDate)
isHoliday(tx | db, officeId, workDate): Promise<boolean>
scheduledEmployees(tx | db, officeId, workDate): Promise<{employeeId, schedule}[]>
// nightly: active employees of the office whose assignment covers workDate
// and whose weekday ∈ workingDays
```

Methods accept an optional tx (the `AuditService.record(tx, …)` pattern) so
punch/nightly transactions resolve schedule reads inside the same tx.
`snapshotFor(schedule)` builds the `ShiftSnapshot` stored on `AttendanceDay`:
template fields + office `timezone` (BR-7).

### 3.4 `SchedulesModule` wiring

`imports: [AccessModule]` (not strictly needed for HR-only routes, but
ScopeService is not used here — skip it; controllers still need only
`@RequirePermission`). `exports: [SchedulesService]`.

**Gate:** HR can create template/assignment/holiday via API; overlap → `422`;
non-HR → `403`; employees see their own snapshot only through attendance reads.

---

## 4. Phase 3 — Punching (≈5h; calculator first, §5)

### 4.1 Per-employee serialization

Every punch/assignment write starts its transaction with the per-employee
lock so the open-session check and the insert are atomic against concurrent
requests:

```sql
SELECT pg_advisory_xact_lock(hashtext('oas_attendance'), hashtext($employeeId))
```

- Implement via the Prisma 8 raw plan builder on the tx
  (`tx.raw.sql\`\``…`.build()`→`tx.query(plan)`), mirroring
`database.health-indicator.ts`. **Phase 0 spike** confirms the tx-level API
in this client version; fallback (already proven in this codebase) is the
employee-row lock `tx.orm.public.Employee.where({id}).forUpdate().first()`.
Either satisfies the gate; pick whichever the spike proves, keep it in one
helper (`attendance/lock.ts` or a private method) so M4/M5 reuse it.
- `src/database/AGENTS.md` says "no raw SQL in `src/`" — the health indicator
  is the standing exception; confine raw SQL to this one lock helper and note
  the exception in the helper's comment. Do not spread raw queries elsewhere.
- **Phase 0 spike outcome (2026-12-18):** the tx-level raw API works in this
  client version — `schedules.service.ts` (`lockEmployee`) and
  `attendance/employee-lock.ts` use it with an identical key, and the
  concurrency e2e (parallel clock-ins → exactly one session) passes against a
  real Postgres. The employee-row-lock fallback is not needed.

### 4.2 `clockIn(actor, { idempotencyKey })` — all inside one tx

1. Lock employee (§4.1).
2. **Idempotency replay:** punch with `(employeeId, idempotencyKey)` exists →
   return `{ punch: original, day: currentDay }` unchanged (`200`). Checked
   before every other rule, including locked days — a replay writes nothing.
3. Load employee + office (`timezone`, `officeId`). Candidate shift: assignments
   covering local today or yesterday (in office tz) — needed because
   `workDate()` requires the shift. Compute
   `workDate = workDate(now, tz, shift)` (`common/time/work-date.ts`).
4. Re-resolve assignment for that `workDate`; none, or weekday ∉ `workingDays`
   → `422 NO_SCHEDULE_FOR_DATE`.
5. **Locked check:** existing day `locked`, or `PayPeriod` (`locked`/`exported`)
   covering `workDate` → `409 DAY_LOCKED`.
6. **Open-session check:** employee's latest punch overall
   (`occurredAt desc, createdAt desc`) is type `in` → `409 OPEN_SESSION_EXISTS`.
7. Insert `Punch { type:'in', occurredAt: clock.now(), workDate, source:'web', idempotencyKey }`.
8. Recompute the day (§4.4) in the same tx.
9. Post-commit: `emitAsync('punch.recorded', { punchId, employeeId, workDate })`,
   failures swallowed + logged (module pattern). No listeners in M3.
10. Return `{ punch, day }` (`200` — action semantics + replay, employees
    controller precedent for non-creation POSTs).

`clockOut` is identical except: step 3–4 replaced by _find the open session_
(latest punch is `in`); none → `409 NO_OPEN_SESSION`; `workDate` = that punch's
stored `workDate` (overnight clock-out lands on the start date); `now <
session.occurredAt` → `422 PUNCH_OUT_OF_ORDER`.

### 4.3 HR adjustment — `adjust(actor, input)` (`attendance:adjust`, 201)

Body: `{ employeeId, type: 'in'|'out', occurredAt (ISO instant), workDate,
reason (trimmed ≥1), idempotencyKey }`. Same lock + replay + locked checks,
in one tx with the audit row:

- Schedule must cover `workDate` (weekday working) **or** an `AttendanceDay`
  already exists for it → else `422 NO_SCHEDULE_FOR_DATE`.
- Insert with `source:'adjustment'`, `adjustedById = actor`, `reason`
  (DB check constraint enforces both).
- `audit.record(tx, { action:'punch.adjusted', entity:'punch', entityId,
after:{ type, occurredAt ISO, workDate, reason } })` — same tx (FR-AUD-1).
- Recompute (§4.4); post-commit emit `adjustment.recorded`.

Calculator pairing is defensive (§5), so an adjustment that creates an odd
sequence (e.g. a second `in`) recomputes deterministically instead of
corrupting the day; HR owns the reason. This is deliberate MVP behavior.

### 4.4 `recomputeDay(tx, employeeId, workDate, schedule, snapshot)` (shared)

1. Load all punches for `(employeeId, workDate)` ordered `occurredAt asc, createdAt asc`.
2. Snapshot: **reuse the stored snapshot if the day exists** (BR-7 — later
   schedule edits never rewrite history); else `snapshotFor(schedule)`.
3. `isHoliday` via §3.3; `isOnLeave = false` (M4 seam, marked in code);
   `cutoffMinutes` from config; `now = clock.now()`.
4. Run the pure calculator (§5); upsert `AttendanceDay` on
   `(employeeId, workDate)` (create-or-update via `first` + `create`/`update`,
   or the client's upsert if the Phase 0 spike confirms it). Never overwrite
   `locked`.

This method is also the M4 entry point (`leave.approved` handler will call it
with `isOnLeave` resolved from the real leave query) and the nightly job's
workhorse — one recompute path, three callers.

### 4.5 Read endpoints (`attendance:read`, scoped)

Scope resolution mirrors `employees.service.ts`: resolve visible employee ids
(self → `[actor]`; team → actor + direct reports; all → no filter) and 404
anything outside — existence stays hidden (scenario 7). Payroll maps to
`self` in M3 (`ScopeService`); the locked-periods-only tightening is M5.

| Route                                                    | Notes                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------- |
| `GET /attendance/days?employeeId&from&to&page&limit`     | paginated, `workDate desc`                                    |
| `GET /attendance/days/:employeeId/:workDate`             | `404 ATTENDANCE_DAY_NOT_FOUND` if missing **or** out of scope |
| `GET /attendance/punches?employeeId&workDate&page&limit` | append-only trail for a day, `occurredAt asc`                 |

Response schemas: `punchResponse`, `attendanceDayResponse` (snapshot object
validated passthrough: template fields + `timezone`), clock response
`{ punch, day }`.

### 4.6 Nightly reconciliation (`nightly.service.ts`)

`@Cron(CronExpression.EVERY_HOUR)` thin trigger → guarded
`attendance.reconcileDueDays(clock.now())` (overlap flag on the provider,
per modules AGENTS.md; `ScheduleModule` already registered):

1. For each office: candidate work dates = local today and yesterday (office
   tz; yesterday covers overnight tails finishing this morning).
2. For each `scheduledEmployees(office, date)` (§3.3): in one tx, lock the
   employee (§4.1); skip if day exists and `locked`; `recomputeDay(…)`.
   The calculator yields `absent` (no punches, past cutoff), `incomplete`
   (open session past cutoff), or `holiday` as applicable; before the cutoff
   instant the day is left alone unless it already exists (then recompute is
   a no-op value-wise). Idempotent: re-running changes nothing — covered by
   test (§6).
3. Lookback bound: only the two candidate dates per run, so a fresh deploy
   backfills at most current/yesterday per office — acceptable MVP, noted as
   a risk (§8).

---

## 5. Phase 2 — Calculator (test-first, ≈4h) — do before endpoints

Pure module `attendance/domain/attendance-calculator.ts`. No imports from
Prisma/Nest. Shift window math in `domain/shift-window.ts` (luxon, same style
as `work-date.ts`; invalid tz/times throw `RangeError` — loud, never silent).

```ts
interface CalculatorPunch { type: 'in' | 'out'; occurredAt: Date }
interface ShiftWindowInput { startTime; endTime; crossesMidnight; graceMinutes; timezone }

shiftWindow(workDate, shift): { start: Date; end: Date; graceEnd: Date; cutoffEnd: Date }
// end = crossesMidnight ? workDate+1 @ endTime : workDate @ endTime (office tz)
// cutoffEnd = end + cutoffMinutes

calculateAttendanceDay(input: {
  punches: CalculatorPunch[];        // any order; calculator sorts
  shift: ShiftWindowInput;
  workDate: string;                  // yyyy-MM-dd
  isHoliday: boolean; isOnLeave: boolean;
  now: Date; cutoffMinutes: number;
}): { firstIn: Date|null; lastOut: Date|null; workedMinutes: number;
      lateMinutes: number; status: DayStatus }
```

### 5.1 Session pairing (total + deterministic)

Sort by `occurredAt` (stable). Walk with state `open: Date|null`:

- `in` while closed → open session; `in` while open → ignored (first `in` wins).
- `out` while open → close session, add `floor((out−in)/60000)` worked minutes
  (per-session floor; tests use whole minutes); `out` while closed → ignored.
- `firstIn` = first session's `in` (else `null`); `lastOut` = last **closed**
  session's `out` (else `null`); a trailing open session contributes 0 worked.

Unpaid breaks are punches (BR-4); `breakMinutes` in the snapshot is
informational and ignored here.

### 5.2 Late (BR-3, scenario 2)

`lateMinutes = firstIn && (firstIn − start) > grace ? (firstIn − start) : 0`
in whole minutes — measured from **shift start**, not grace end (09:11 vs
09:00 start + 10 grace → `late`, `late_minutes = 11`). Exactly at grace → 0.
Early arrival → 0, worked counts from `firstIn`.

### 5.3 Status precedence (BR-5), evaluated in order

1. `isHoliday` → `holiday`
2. `isOnLeave` → `on_leave`
3. no punches → `absent` (pure derivation at any `now`; the service never
   persists an empty day before the cutoff — see note below)
4. `now > cutoffEnd` and open session → `incomplete`
5. `lateMinutes > 0` → `late`
6. else → `present`

Persistence note: the calculator is pure and also answers "no punches before
cutoff" as `absent`; the _service_ never persists an empty day before the
cutoff (days are created by a punch, or by nightly once due, §4.6). Unit
tests pin both behaviors separately.

### 5.4 Required test matrix (from §6 Part B — every row a test)

| Case                                                        | Expected                                                   |
| ----------------------------------------------------------- | ---------------------------------------------------------- |
| On time in, out at shift end                                | `present`, worked = 540 (09:00–18:00)                      |
| In at start+grace exactly                                   | `present`, `lateMinutes 0`                                 |
| In at start+grace+1                                         | `late`, `lateMinutes = grace+1`                            |
| Early arrival (40 min before)                               | `present`, worked from actual `in`                         |
| Overnight 22:00–06:00, in Mon 21:58, out Tue 06:03          | one Mon day, `present`, worked 485                         |
| Multiple sessions (in/out/in/out)                           | worked = sum of both; breaks excluded                      |
| Open session, `now ≤ cutoffEnd`                             | `present`/`late` per firstIn, worked excludes open         |
| Open session, `now > cutoffEnd`                             | `incomplete`                                               |
| No punches, `now ≤ cutoffEnd`                               | pure result `absent`, worked 0 (not persisted — §5.3 note) |
| No punches, `now > cutoffEnd`                               | `absent`                                                   |
| Holiday, with punches                                       | `holiday`, worked still computed                           |
| Holiday, no punches                                         | `holiday`, 0                                               |
| Approved leave, with punches                                | `on_leave`, worked still computed                          |
| Approved leave, no punches                                  | `on_leave`, 0                                              |
| Holiday + leave same day                                    | `holiday` (precedence)                                     |
| Timezone boundary (punch 23:5xZ = next local day, Manila)   | correct local window                                       |
| Defensive pairing: `in, in, out, out` (adjustment artifact) | one session counted, no throw                              |

**Mid-M3 gate (§13): calculator spec fully green before any endpoint code.**
Coverage of `domain/` ≥90% (functional-spec NFR) — check with `bun run test:cov`
scoped to the domain folder.

---

## 6. Tests (≈2h, inside phases above)

### 6.1 Fake clock for e2e/integration

`createTestApp()` gains an option: pass a mutable fake
(`{ now: () => Date, set(iso) }`) and `.overrideProvider(ClockService).useValue(fake)`
before compile. `AttendanceModule` registers `ClockService` like
`EmployeesModule` does. All scenario times are then deterministic; write
helpers converting Manila-local wall times to instants
(`2026-01-05` is a Monday; 09:00 Manila = `01:00Z`).

### 6.2 Suites

- **Unit:** `range-overlap.spec.ts`; `shift-window.spec.ts` (same-day,
  overnight, cutoff math, invalid tz throws); `attendance-calculator.spec.ts`
  (§5.4 matrix).
- **E2E `schedules.e2e-spec.ts`:** template CRUD + name conflict; assignment
  create, overlap rejected (closed-vs-open and touching-edge), second open
  assignment rejected; holiday create + duplicate `409`; employee/manager get
  `403` on `schedules:manage` routes.
- **E2E `attendance.e2e-spec.ts`:**
  - Scenario 1 overnight (fake clock Mon 21:58 → Tue 06:03 Manila): one
    Monday day, `present`, 485 worked.
  - Scenario 2 late: in 09:11, grace 10 → `late`, `lateMinutes 11`.
  - Scenario 3 double-tap: same key twice → identical bodies, one punch row.
  - Scenario 4: second clock-in (new key) while open → `409 OPEN_SESSION_EXISTS`;
    clock-out with no open session → `409 NO_OPEN_SESSION`.
  - Scenario 7 scope: manager reads report's day `200`; non-report `404`;
    employee reads own only.
  - Unscheduled: clock-in on non-working weekday / without assignment →
    `422 NO_SCHEDULE_FOR_DATE`.
  - Adjustment: HR adds punch with reason → day recomputes, audit row exists
    (assert via DB), missing reason → `400` (Zod), non-HR → `403`.
  - Nightly: due day with no punches → `absent`; open session past cutoff →
    `incomplete`; re-run `reconcileDueDays` → unchanged (idempotent).
  - Locked seam: insert a `locked`/`exported` `PayPeriod` covering the date
    directly via DB → clock-in and adjustment both `409 DAY_LOCKED`.
- **Integration (concurrency, real DB):** fire two clock-ins in parallel
  (different keys) → exactly one `200`, one `409`, one punch + one session;
  parallel same-key → both `200`, identical punch id, one row. (Supertest
  against the test app is sufficient; keep in the e2e file if the integration
  config adds friction — Phase 0 checks `vitest.config.integration.ts`.)

Assertions check **stable error codes**, not just HTTP status (definition of
done), mirroring M2 e2e style.

---

## 7. Seed extension (dev seed only)

`seed.ts` stays idempotent and gains, after the HR admin:

1. Shift template `Regular (09:00–18:00)`: grace 10, break 60, workingDays
   `[1,2,3,4,5]`, active.
2. Demo employee `employee@oas.local` (password from `SEED_ADMIN_PASSWORD`
   override pattern — rename usage to a shared dev-password const), role
   `employee`, manager = HR admin, hireDate `2026-01-05`.
3. `ScheduleAssignment` for HR admin and demo employee → template,
   `effectiveFrom 2026-01-05`, open-ended.

E2E suites keep using `seedPeople()` + API calls (no dependence on dev seed).
README/credentials update lands in M6 per roadmap; note it in Phase 5.

---

## 8. Risks and mitigations

| Risk                                                                              | Mitigation                                                                                                                                                                      |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prisma 8 rc tx raw-query API differs from `db.raw`                                | Phase 0 spike; fallback to employee-row `forUpdate()` lock (proven pattern). Gate test is mechanism-agnostic.                                                                   |
| `workDate()` needs a shift before the date is known                               | §4.2 steps 3–4: resolve candidate by local today/yesterday, compute, re-resolve. Covered by overnight + gap unit tests.                                                         |
| Schedule edits rewrite history                                                    | Snapshot reuse in `recomputeDay` (BR-7); test: change template timing after a punch, recompute keeps original snapshot values.                                                  |
| Closed-vs-open assignment overlap slips past DB index                             | App-level check under per-employee lock (§3.2) + pure helper tests.                                                                                                             |
| Adjustment creates nonsense sequences                                             | Calculator pairing is total (§5.1); adjustment is audited HR-only. Never a write-path invariant.                                                                                |
| Nightly job multi-tz / missed days on deploy                                      | Per-office local-date candidates (§4.6); bounded lookback accepted for MVP — backfill tooling is Phase 2 if needed.                                                             |
| Open-session detection via "latest punch" vs adjustments inserting future punches | Documented MVP semantics (§4.2 step 6); adjustments with future `occurredAt` intentionally block clock-in until clocked out — matches "unresolved session" reading of FR-ATT-5. |
| Seconds-level truncation surprises worked/late minutes                            | Per-session floor (§5.1); real-world ≤59s/session; tests pin whole-minute behavior.                                                                                             |

---

## 9. Phase order, estimates, gates

| Phase | Work                                                                                                                                                                   | Est. | Gate                                                             |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ---------------------------------------------------------------- |
| 0     | Spikes: tables in dev/test DBs (`db:init`, `migration:status`), tx lock mechanism, upsert availability, integration config check; fake-clock helper                    | 0.5h | Lock mechanism chosen and recorded in this doc                   |
| 1     | Schedules module (§3) + `range-overlap` unit tests + schedules e2e                                                                                                     | 3h   | HR CRUD works; overlap `422`; non-HR `403`                       |
| 2     | `shift-window` + calculator, test-first (§5)                                                                                                                           | 4h   | **Mid-M3 gate:** full §5.4 matrix green, `domain/` coverage ≥90% |
| 3     | Punch path (§4.1–4.5) + cutoff env + events                                                                                                                            | 5h   | Scenarios 1–4, 7 green in e2e                                    |
| 4     | Nightly (§4.6) + concurrency/idempotency tests + seed (§7)                                                                                                             | 2h   | Parallel clock-ins = one session; reconcile idempotent           |
| 5     | Verify & close: `bun run test`, `bun run test:e2e`, `bun run build`, `bun run lint`; update `05-implementation-plan.md` M3 status; note seed credentials for M6 README | —    | All green; demo via API with seeded employee                     |

## 10. Definition of done (M3 slice of §11)

- [ ] No contract change (or, if Phase 0 finds a gap: contract edit +
      `contract:emit` + `db:init`, reversible, called out in the PR)
- [ ] DTOs validated with Zod; entities never returned directly (response schemas)
- [ ] `@RequirePermission` on every route; scope applied on every read/write target
- [ ] Calculator + shift-window + overlap in pure domain code with unit tests
- [ ] Integration/e2e: concurrency, idempotency replay, scenarios 1–4 + 7, nightly idempotence, locked-seam rejection
- [ ] Audit row for HR adjustment, same tx; `punch.recorded`/`adjustment.recorded` emitted post-commit
- [ ] Stable error codes documented in §3/§4 tables; Swagger surface auto-generated from routes (existing modules add no per-route decorators — follow suit)
- [ ] CI green: lint, unit, e2e, build

---

# Appendix A - Complete M3 codebase (type this in, in this order)

Added 2026-12-18 at the author request so M3 can be hand-coded from this
document. Every listing below is the exact, complete content of the file
at the path in its heading - no excerpts, no placeholders. The code was
implemented and verified against a real Postgres before being embedded:
`bun run build` clean, 86 unit tests pass, 43 e2e tests pass (15 new:
6 schedules + 9 attendance, including parallel clock-in concurrency).
The same files currently exist in the working tree; to code M3 truly by
hand from scratch, delete/revert the paths below and type them in phase
order (calculator domain code first, per the section 9 gates).

Two small edits outside the listings:

1. `api/src/config/env.schema.ts` - add one line after `APP_TIMEZONE_DEFAULT`:

   ```ts
   // Minutes after shift end before a day may be marked absent/incomplete (M3).
   ATTENDANCE_CUTOFF_MINUTES: z.coerce.number().int().min(0).default(120),
   ```

2. `api/.env.example` - add:

   ```
   # Minutes after shift end before a day is marked absent/incomplete (M3).
   ATTENDANCE_CUTOFF_MINUTES=120
   ```

## Phase 1 - Schedules module

### `api/src/modules/schedules/domain/range-overlap.ts`

```ts
/**
 * Inclusive date-range overlap for schedule assignments (FR-SCH-2).
 * Dates are ISO `yyyy-MM-dd` strings, so lexicographic comparison is
 * chronological comparison. A `null` end means open-ended (+∞).
 */
const OPEN_END = '9999-12-31';

export function rangesOverlap(
  aFrom: string,
  aTo: string | null,
  bFrom: string,
  bTo: string | null,
): boolean {
  const aEnd = aTo ?? OPEN_END;
  const bEnd = bTo ?? OPEN_END;
  return aFrom <= bEnd && bFrom <= aEnd;
}
```

### `api/src/modules/schedules/domain/range-overlap.spec.ts`

```ts
import { rangesOverlap } from './range-overlap.js';

describe('rangesOverlap', () => {
  it('detects overlapping closed ranges', () => {
    expect(rangesOverlap('2026-01-01', '2026-01-10', '2026-01-05', '2026-01-20')).toBe(true);
  });

  it('treats a shared boundary day as overlap (inclusive ranges)', () => {
    expect(rangesOverlap('2026-01-01', '2026-01-10', '2026-01-10', '2026-01-20')).toBe(true);
  });

  it('allows back-to-back ranges (ends Jan 10, starts Jan 11)', () => {
    expect(rangesOverlap('2026-01-01', '2026-01-10', '2026-01-11', '2026-01-20')).toBe(false);
  });

  it('treats null end as open-ended', () => {
    expect(rangesOverlap('2026-01-01', null, '2027-05-01', '2027-05-31')).toBe(true);
    expect(rangesOverlap('2027-05-01', '2027-05-31', '2026-01-01', null)).toBe(true);
  });

  it('two open-ended ranges always overlap', () => {
    expect(rangesOverlap('2026-01-01', null, '2028-01-01', null)).toBe(true);
  });

  it('closed range before an open range does not overlap', () => {
    expect(rangesOverlap('2026-01-01', '2026-06-30', '2026-07-01', null)).toBe(false);
  });

  it('identical ranges overlap', () => {
    expect(rangesOverlap('2026-01-01', '2026-01-31', '2026-01-01', '2026-01-31')).toBe(true);
  });
});
```

### `api/src/modules/schedules/schedules.schema.ts`

```ts
import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';

export const uuidSchema = z.uuid();

const nameSchema = z.string().trim().min(1).max(120);
const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm (24-hour)');
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

const nonEmptyPatch = (msg: string) => (v: object) =>
  Object.keys(v).length > 0 ? true : msg;

function timesConsistent(v: {
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
}): boolean {
  return v.crossesMidnight ? v.endTime < v.startTime : v.endTime > v.startTime;
}

export const createShiftTemplateSchema = z
  .strictObject({
    name: nameSchema,
    startTime: timeSchema,
    endTime: timeSchema,
    crossesMidnight: z.boolean().default(false),
    graceMinutes: z.number().int().min(0).max(24 * 60).default(0),
    breakMinutes: z.number().int().min(0).max(24 * 60).default(0),
    workingDays: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .refine((days) => new Set(days).size === days.length, 'Duplicate working day'),
    active: z.boolean().default(true),
  })
  .refine(timesConsistent, 'Shift times are inconsistent with crossesMidnight');

export const updateShiftTemplateSchema = z
  .strictObject({
    name: nameSchema.optional(),
    startTime: timeSchema.optional(),
    endTime: timeSchema.optional(),
    crossesMidnight: z.boolean().optional(),
    graceMinutes: z.number().int().min(0).max(24 * 60).optional(),
    breakMinutes: z.number().int().min(0).max(24 * 60).optional(),
    workingDays: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .refine((days) => new Set(days).size === days.length, 'Duplicate working day')
      .optional(),
    active: z.boolean().optional(),
  })
  .refine(nonEmptyPatch('Nothing to update'));

export const listShiftTemplatesQuerySchema = paginationQuerySchema.extend({
  activeOnly: z.enum(['true', 'false']).optional(),
});

export const createAssignmentSchema = z
  .strictObject({
    employeeId: uuidSchema,
    shiftTemplateId: uuidSchema,
    effectiveFrom: dateSchema,
    effectiveTo: dateSchema.nullable().optional(),
  })
  .refine(
    (v) =>
      v.effectiveTo == null || v.effectiveTo >= v.effectiveFrom,
    'effectiveTo must be on or after effectiveFrom',
  );

export const updateAssignmentSchema = z
  .strictObject({
    shiftTemplateId: uuidSchema.optional(),
    effectiveFrom: dateSchema.optional(),
    effectiveTo: dateSchema.nullable().optional(),
  })
  .refine(nonEmptyPatch('Nothing to update'));

export const listAssignmentsQuerySchema = paginationQuerySchema.extend({
  employeeId: uuidSchema.optional(),
  activeOnly: z.enum(['true', 'false']).optional(),
});

export const createHolidaySchema = z.strictObject({
  officeId: uuidSchema,
  date: dateSchema,
  name: nameSchema,
});

export const updateHolidaySchema = z
  .strictObject({
    date: dateSchema.optional(),
    name: nameSchema.optional(),
  })
  .refine(nonEmptyPatch('Nothing to update'));

export const listHolidaysQuerySchema = paginationQuerySchema.extend({
  officeId: uuidSchema.optional(),
});

// Response schemas. Times are normalized to HH:mm by the service (the
// pg/time-string codec outputs HH:mm:ss).
export const shiftTemplateResponseSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  startTime: timeSchema,
  endTime: timeSchema,
  crossesMidnight: z.boolean(),
  graceMinutes: z.number().int(),
  breakMinutes: z.number().int(),
  workingDays: z.array(z.number().int()),
  active: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const assignmentResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  shiftTemplateId: uuidSchema,
  effectiveFrom: dateSchema,
  effectiveTo: dateSchema.nullable(),
  createdAt: z.string(),
});

export const holidayResponseSchema = z.object({
  id: uuidSchema,
  officeId: uuidSchema,
  date: dateSchema,
  name: z.string(),
  createdAt: z.string(),
});

export type CreateShiftTemplateInput = z.infer<typeof createShiftTemplateSchema>;
export type UpdateShiftTemplateInput = z.infer<typeof updateShiftTemplateSchema>;
export type ListShiftTemplatesQuery = z.infer<typeof listShiftTemplatesQuerySchema>;
export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;
export type UpdateAssignmentInput = z.infer<typeof updateAssignmentSchema>;
export type ListAssignmentsQuery = z.infer<typeof listAssignmentsQuerySchema>;
export type CreateHolidayInput = z.infer<typeof createHolidaySchema>;
export type UpdateHolidayInput = z.infer<typeof updateHolidaySchema>;
export type ListHolidaysQuery = z.infer<typeof listHolidaysQuerySchema>;
```

### `api/src/modules/schedules/schedules.service.ts`

```ts
import { HttpStatus, Injectable } from '@nestjs/common';
import { and, or } from '@prisma/orm-postgres/orm-client';
import { DateTime } from 'luxon';
import { PrismaService } from '../../database/prisma.service.js';
import { DomainException } from '../../common/errors/domain.exception.js';
import { isUniqueViolation } from '../../common/utils/unique-violation.js';
import {
  paginatedResult,
  resolvePagination,
  type PaginatedResult,
} from '../../common/pagination/pagination.js';
import type { DbTransaction } from '../audit/audit.service.js';
import { rangesOverlap } from './domain/range-overlap.js';
import {
  assignmentResponseSchema,
  holidayResponseSchema,
  shiftTemplateResponseSchema,
  type CreateAssignmentInput,
  type CreateHolidayInput,
  type CreateShiftTemplateInput,
  type ListAssignmentsQuery,
  type ListHolidaysQuery,
  type ListShiftTemplatesQuery,
  type UpdateAssignmentInput,
  type UpdateHolidayInput,
  type UpdateShiftTemplateInput,
} from './schedules.schema.js';

const notFound = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.NOT_FOUND);
const unprocessable = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.UNPROCESSABLE_ENTITY);
const conflict = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.CONFLICT);

/** A shift template resolved for one employee on one date, plus office context. */
export interface ResolvedSchedule {
  readonly shiftTemplateId: string;
  readonly name: string;
  readonly startTime: string; // HH:mm
  readonly endTime: string; // HH:mm
  readonly crossesMidnight: boolean;
  readonly graceMinutes: number;
  readonly breakMinutes: number;
  readonly workingDays: number[];
  readonly officeId: string;
  readonly timezone: string;
}

/** The value-object shape stored on `AttendanceDay.shift` (BR-7). */
export interface ShiftSnapshotValue {
  readonly shiftTemplateId: string;
  readonly name: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly crossesMidnight: boolean;
  readonly graceMinutes: number;
  readonly breakMinutes: number;
  readonly timezone: string;
}

function normalizeTime(value: string): string {
  return value.slice(0, 5); // pg/time-string outputs HH:mm:ss
}

function toDbTime(hhmm: string): string {
  return `${hhmm}:00`;
}

type DbClient = DbTransaction | PrismaService['db'];

@Injectable()
export class SchedulesService {
  constructor(private readonly prisma: PrismaService) {}

  // ── Shift templates ────────────────────────────────────────────────────

  async listShiftTemplates(
    query: ListShiftTemplatesQuery,
  ): Promise<PaginatedResult<unknown>> {
    const page = resolvePagination(query);
    let q = this.prisma.db.orm.public.ShiftTemplate;
    if (query.activeOnly === 'true') q = q.where({ active: true });
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((t) => t.name.asc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapTemplate), total.n, page);
  }

  async getShiftTemplate(id: string) {
    return mapTemplate(await this.templateOrThrow(id));
  }

  async createShiftTemplate(input: CreateShiftTemplateInput) {
    try {
      return mapTemplate(
        await this.prisma.db.orm.public.ShiftTemplate.create({
          name: input.name,
          startTime: toDbTime(input.startTime),
          endTime: toDbTime(input.endTime),
          crossesMidnight: input.crossesMidnight,
          graceMinutes: input.graceMinutes,
          breakMinutes: input.breakMinutes,
          workingDays: input.workingDays,
          active: input.active,
        }),
      );
    } catch (err) {
      throw conflictOr(
        err,
        'SHIFT_TEMPLATE_NAME_TAKEN',
        'A shift template with this name already exists.',
      );
    }
  }

  async updateShiftTemplate(id: string, input: UpdateShiftTemplateInput) {
    const before = await this.templateOrThrow(id);

    const effectiveStart = input.startTime ?? normalizeTime(before.startTime);
    const effectiveEnd = input.endTime ?? normalizeTime(before.endTime);
    const effectiveCrosses = input.crossesMidnight ?? before.crossesMidnight;
    const consistent = effectiveCrosses
      ? effectiveEnd < effectiveStart
      : effectiveEnd > effectiveStart;
    if (!consistent) {
      throw unprocessable(
        'SHIFT_TIMES_INCONSISTENT',
        'Shift times are inconsistent with the crosses-midnight flag.',
      );
    }

    const patch: {
      name?: string;
      startTime?: string;
      endTime?: string;
      crossesMidnight?: boolean;
      graceMinutes?: number;
      breakMinutes?: number;
      workingDays?: number[];
      active?: boolean;
    } = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.startTime !== undefined) patch.startTime = toDbTime(input.startTime);
    if (input.endTime !== undefined) patch.endTime = toDbTime(input.endTime);
    if (input.crossesMidnight !== undefined) patch.crossesMidnight = input.crossesMidnight;
    if (input.graceMinutes !== undefined) patch.graceMinutes = input.graceMinutes;
    if (input.breakMinutes !== undefined) patch.breakMinutes = input.breakMinutes;
    if (input.workingDays !== undefined) patch.workingDays = input.workingDays;
    if (input.active !== undefined) patch.active = input.active;

    try {
      const updated =
        Object.keys(patch).length === 0
          ? before
          : await this.prisma.db.orm.public.ShiftTemplate.where({ id }).update(patch);
      return mapTemplate(
        required(updated, () =>
          notFound('SHIFT_TEMPLATE_NOT_FOUND', 'Shift template not found.'),
        ),
      );
    } catch (err) {
      throw conflictOr(
        err,
        'SHIFT_TEMPLATE_NAME_TAKEN',
        'A shift template with this name already exists.',
      );
    }
  }

  // ── Assignments ────────────────────────────────────────────────────────

  async listAssignments(
    query: ListAssignmentsQuery,
  ): Promise<PaginatedResult<unknown>> {
    const page = resolvePagination(query);
    let q = this.prisma.db.orm.public.ScheduleAssignment;
    if (query.employeeId) q = q.where({ employeeId: query.employeeId });
    if (query.activeOnly === 'true') q = q.where((a) => a.effectiveTo.isNull());
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((a) => a.effectiveFrom.desc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapAssignment), total.n, page);
  }

  async getAssignment(id: string) {
    return mapAssignment(await this.assignmentOrThrow(id));
  }

  async createAssignment(input: CreateAssignmentInput) {
    await this.employeeRefOrThrow(input.employeeId);
    await this.templateRefOrThrow(input.shiftTemplateId);
    const effectiveTo = input.effectiveTo ?? null;

    try {
      return await this.prisma.db.transaction(async (tx) => {
        await lockEmployee(tx, input.employeeId);
        await this.assertNoOverlap(tx, input.employeeId, input.effectiveFrom, effectiveTo, null);
        const row = await tx.orm.public.ScheduleAssignment.create({
          employeeId: input.employeeId,
          shiftTemplateId: input.shiftTemplateId,
          effectiveFrom: input.effectiveFrom,
          effectiveTo,
        });
        return mapAssignment(row);
      });
    } catch (err) {
      // Backstop: the partial unique index (one open assignment per employee).
      throw conflictOr(err, 'SCHEDULE_OVERLAP', 'The employee already has a shift assignment covering that period.');
    }
  }

  async updateAssignment(id: string, input: UpdateAssignmentInput) {
    const before = await this.assignmentOrThrow(id);
    if (input.shiftTemplateId) await this.templateRefOrThrow(input.shiftTemplateId);

    const effectiveFrom = input.effectiveFrom ?? before.effectiveFrom;
    const effectiveTo =
      input.effectiveTo !== undefined ? input.effectiveTo : before.effectiveTo;
    if (effectiveTo !== null && effectiveTo < effectiveFrom) {
      throw unprocessable(
        'SCHEDULE_RANGE_INVALID',
        'effectiveTo must be on or after effectiveFrom.',
      );
    }

    const patch: {
      shiftTemplateId?: string;
      effectiveFrom?: string;
      effectiveTo?: string | null;
    } = {};
    if (input.shiftTemplateId !== undefined) patch.shiftTemplateId = input.shiftTemplateId;
    if (input.effectiveFrom !== undefined) patch.effectiveFrom = input.effectiveFrom;
    if (input.effectiveTo !== undefined) patch.effectiveTo = input.effectiveTo;

    try {
      return await this.prisma.db.transaction(async (tx) => {
        await lockEmployee(tx, before.employeeId);
        await this.assertNoOverlap(tx, before.employeeId, effectiveFrom, effectiveTo, id);
        const updated =
          Object.keys(patch).length === 0
            ? before
            : await tx.orm.public.ScheduleAssignment.where({ id }).update(patch);
        return mapAssignment(
          required(updated, () =>
            notFound('SCHEDULE_ASSIGNMENT_NOT_FOUND', 'Schedule assignment not found.'),
          ),
        );
      });
    } catch (err) {
      throw conflictOr(err, 'SCHEDULE_OVERLAP', 'The employee already has a shift assignment covering that period.');
    }
  }

  // ── Holidays ───────────────────────────────────────────────────────────

  async listHolidays(query: ListHolidaysQuery): Promise<PaginatedResult<unknown>> {
    const page = resolvePagination(query);
    let q = this.prisma.db.orm.public.Holiday;
    if (query.officeId) q = q.where({ officeId: query.officeId });
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((h) => h.date.asc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapHoliday), total.n, page);
  }

  async getHoliday(id: string) {
    return mapHoliday(await this.holidayOrThrow(id));
  }

  async createHoliday(input: CreateHolidayInput) {
    await this.officeRefOrThrow(input.officeId);
    try {
      return mapHoliday(
        await this.prisma.db.orm.public.Holiday.create({
          officeId: input.officeId,
          date: input.date,
          name: input.name,
        }),
      );
    } catch (err) {
      throw conflictOr(
        err,
        'HOLIDAY_DATE_TAKEN',
        'A holiday already exists for this office on that date.',
      );
    }
  }

  async updateHoliday(id: string, input: UpdateHolidayInput) {
    await this.holidayOrThrow(id);
    const patch: { date?: string; name?: string } = {};
    if (input.date !== undefined) patch.date = input.date;
    if (input.name !== undefined) patch.name = input.name;
    try {
      const updated =
        Object.keys(patch).length === 0
          ? await this.holidayOrThrow(id)
          : await this.prisma.db.orm.public.Holiday.where({ id }).update(patch);
      return mapHoliday(
        required(updated, () =>
          notFound('HOLIDAY_NOT_FOUND', 'Holiday not found.'),
        ),
      );
    } catch (err) {
      throw conflictOr(
        err,
        'HOLIDAY_DATE_TAKEN',
        'A holiday already exists for this office on that date.',
      );
    }
  }

  // ── Read-resolution API for the attendance module ──────────────────────

  /** Assignment + template covering `workDate` for the employee, or null. */
  async resolveSchedule(
    tx: DbTransaction,
    employeeId: string,
    workDate: string,
  ): Promise<ResolvedSchedule | null> {
    const assignment = await tx.orm.public.ScheduleAssignment.where((a) =>
      and(
        a.employeeId.eq(employeeId),
        a.effectiveFrom.lte(workDate),
        or(a.effectiveTo.isNull(), a.effectiveTo.gte(workDate)),
      ),
    ).first();
    if (!assignment) return null;

    const template = await tx.orm.public.ShiftTemplate.first({
      id: assignment.shiftTemplateId,
    });
    const employee = await tx.orm.public.Employee.first({ id: employeeId });
    if (!template || !employee) return null;

    const office = await tx.orm.public.Office.first({ id: employee.officeId });
    if (!office) return null;

    return {
      shiftTemplateId: template.id,
      name: template.name,
      startTime: normalizeTime(template.startTime),
      endTime: normalizeTime(template.endTime),
      crossesMidnight: template.crossesMidnight,
      graceMinutes: template.graceMinutes,
      breakMinutes: template.breakMinutes,
      workingDays: [...template.workingDays],
      officeId: office.id,
      timezone: office.timezone,
    };
  }

  async isHoliday(
    tx: DbTransaction,
    officeId: string,
    workDate: string,
  ): Promise<boolean> {
    const row = await tx.orm.public.Holiday.first({ officeId, date: workDate });
    return row !== null;
  }

  /** Snapshot stored on AttendanceDay (BR-7: office tz captured at creation). */
  snapshotFor(schedule: ResolvedSchedule): ShiftSnapshotValue {
    return {
      shiftTemplateId: schedule.shiftTemplateId,
      name: schedule.name,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      crossesMidnight: schedule.crossesMidnight,
      graceMinutes: schedule.graceMinutes,
      breakMinutes: schedule.breakMinutes,
      timezone: schedule.timezone,
    };
  }

  /**
   * Active employees of an office scheduled on `workDate` (assignment covers
   * the date and the ISO weekday is a working day). Used by the nightly job.
   */
  async scheduledEmployeesForDate(
    client: DbClient,
    officeId: string,
    workDate: string,
  ): Promise<{ employeeId: string; schedule: ResolvedSchedule }[]> {
    const office = await client.orm.public.Office.first({ id: officeId });
    if (!office) return [];

    const assignments = await client.orm.public.ScheduleAssignment.where((a) =>
      and(
        a.effectiveFrom.lte(workDate),
        or(a.effectiveTo.isNull(), a.effectiveTo.gte(workDate)),
      ),
    ).all();
    if (assignments.length === 0) return [];

    const employeeIds = [...new Set(assignments.map((a) => a.employeeId))];
    const employees = await client.orm.public.Employee.where((e) =>
      and(
        e.id.in(employeeIds),
        e.officeId.eq(officeId),
        e.status.eq('active'),
      ),
    ).all();
    const employeeById = new Map(employees.map((e) => [e.id, e]));

    const templateIds = [...new Set(assignments.map((a) => a.shiftTemplateId))];
    const templates = await client.orm.public.ShiftTemplate.where((t) =>
      t.id.in(templateIds),
    ).all();
    const templateById = new Map(templates.map((t) => [t.id, t]));

    // ISO weekday (Mon=1..Sun=7) of the work date, zone-independent.
    const weekday = DateTime.fromISO(workDate, { zone: 'utc' }).weekday;

    const result: { employeeId: string; schedule: ResolvedSchedule }[] = [];
    for (const assignment of assignments) {
      const employee = employeeById.get(assignment.employeeId);
      const template = templateById.get(assignment.shiftTemplateId);
      if (!employee || !template) continue;
      if (!template.workingDays.includes(weekday)) continue;
      result.push({
        employeeId: employee.id,
        schedule: {
          shiftTemplateId: template.id,
          name: template.name,
          startTime: normalizeTime(template.startTime),
          endTime: normalizeTime(template.endTime),
          crossesMidnight: template.crossesMidnight,
          graceMinutes: template.graceMinutes,
          breakMinutes: template.breakMinutes,
          workingDays: [...template.workingDays],
          officeId: office.id,
          timezone: office.timezone,
        },
      });
    }
    return result;
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private async assertNoOverlap(
    tx: DbTransaction,
    employeeId: string,
    from: string,
    to: string | null,
    excludeId: string | null,
  ): Promise<void> {
    const existing = await tx.orm.public.ScheduleAssignment.where({
      employeeId,
    }).all();
    const clash = existing.some(
      (a) =>
        a.id !== excludeId &&
        rangesOverlap(from, to, a.effectiveFrom, a.effectiveTo),
    );
    if (clash) {
      throw unprocessable(
        'SCHEDULE_OVERLAP',
        'The employee already has a shift assignment covering that period.',
      );
    }
  }

  private async templateOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.ShiftTemplate.first({ id });
    if (!row) throw notFound('SHIFT_TEMPLATE_NOT_FOUND', 'Shift template not found.');
    return row;
  }

  private async templateRefOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.ShiftTemplate.first({ id });
    if (!row)
      throw unprocessable('SHIFT_TEMPLATE_NOT_FOUND', 'Shift template not found.');
    if (!row.active)
      throw unprocessable('SHIFT_TEMPLATE_INACTIVE', 'Shift template is inactive.');
  }

  private async assignmentOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.ScheduleAssignment.first({ id });
    if (!row)
      throw notFound('SCHEDULE_ASSIGNMENT_NOT_FOUND', 'Schedule assignment not found.');
    return row;
  }

  private async holidayOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.Holiday.first({ id });
    if (!row) throw notFound('HOLIDAY_NOT_FOUND', 'Holiday not found.');
    return row;
  }

  private async employeeRefOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.Employee.first({ id });
    if (!row) throw unprocessable('EMPLOYEE_NOT_FOUND', 'Employee not found.');
  }

  private async officeRefOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.Office.first({ id });
    if (!row) throw unprocessable('OFFICE_NOT_FOUND', 'Office not found.');
  }
}

/**
 * Per-employee advisory lock (plan §4.1), keyed identically in the attendance
 * module so assignment writes and punch writes for one employee serialize
 * against each other. Raw SQL is confined to this helper (and its attendance
 * twin) — the documented exception to the no-raw-SQL rule, alongside the
 * health indicator.
 */
async function lockEmployee(tx: DbTransaction, employeeId: string): Promise<void> {
  const plan = tx.raw.sql`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext('oas_attendance'), hashtext(${employeeId})) AS locked) AS lock_subquery`
    .returnsRow({ ok: 'pg/int4@1' })
    .build();
  await tx.query(plan);
}

function mapTemplate(row: {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  graceMinutes: number;
  breakMinutes: number;
  workingDays: readonly number[];
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return shiftTemplateResponseSchema.parse({
    ...row,
    workingDays: [...row.workingDays],
    startTime: normalizeTime(row.startTime),
    endTime: normalizeTime(row.endTime),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function mapAssignment(row: {
  id: string;
  employeeId: string;
  shiftTemplateId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: Date;
}) {
  return assignmentResponseSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
  });
}

function mapHoliday(row: {
  id: string;
  officeId: string;
  date: string;
  name: string;
  createdAt: Date;
}) {
  return holidayResponseSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
  });
}

function conflictOr(err: unknown, code: string, message: string): unknown {
  return isUniqueViolation(err) ? conflict(code, message) : err;
}

function required<T>(row: T | null | undefined, err: () => Error): T {
  if (row == null) throw err();
  return row;
}
```

### `api/src/modules/schedules/schedules.controller.ts`

```ts
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { SchedulesService } from './schedules.service.js';
import {
  createAssignmentSchema,
  createHolidaySchema,
  createShiftTemplateSchema,
  listAssignmentsQuerySchema,
  listHolidaysQuerySchema,
  listShiftTemplatesQuerySchema,
  updateAssignmentSchema,
  updateHolidaySchema,
  updateShiftTemplateSchema,
  uuidSchema,
  type CreateAssignmentInput,
  type CreateHolidayInput,
  type CreateShiftTemplateInput,
  type ListAssignmentsQuery,
  type ListHolidaysQuery,
  type ListShiftTemplatesQuery,
  type UpdateAssignmentInput,
  type UpdateHolidayInput,
  type UpdateShiftTemplateInput,
} from './schedules.schema.js';

@Controller('schedules')
export class SchedulesController {
  constructor(private readonly schedules: SchedulesService) {}

  // ── Shift templates ────────────────────────────────────────────────────

  @Get('shift-templates')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  listShiftTemplates(
    @Query({ schema: listShiftTemplatesQuerySchema }) query: ListShiftTemplatesQuery,
  ) {
    return this.schedules.listShiftTemplates(query);
  }

  @Get('shift-templates/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  getShiftTemplate(@Param('id', { schema: uuidSchema }) id: string) {
    return this.schedules.getShiftTemplate(id);
  }

  @Post('shift-templates')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.CREATED)
  createShiftTemplate(
    @Body({ schema: createShiftTemplateSchema }) body: CreateShiftTemplateInput,
  ) {
    return this.schedules.createShiftTemplate(body);
  }

  @Patch('shift-templates/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  updateShiftTemplate(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateShiftTemplateSchema }) body: UpdateShiftTemplateInput,
  ) {
    return this.schedules.updateShiftTemplate(id, body);
  }

  // ── Assignments ────────────────────────────────────────────────────────

  @Get('assignments')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  listAssignments(
    @Query({ schema: listAssignmentsQuerySchema }) query: ListAssignmentsQuery,
  ) {
    return this.schedules.listAssignments(query);
  }

  @Get('assignments/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  getAssignment(@Param('id', { schema: uuidSchema }) id: string) {
    return this.schedules.getAssignment(id);
  }

  @Post('assignments')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.CREATED)
  createAssignment(
    @Body({ schema: createAssignmentSchema }) body: CreateAssignmentInput,
  ) {
    return this.schedules.createAssignment(body);
  }

  @Patch('assignments/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  updateAssignment(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateAssignmentSchema }) body: UpdateAssignmentInput,
  ) {
    return this.schedules.updateAssignment(id, body);
  }

  // ── Holidays ───────────────────────────────────────────────────────────

  @Get('holidays')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  listHolidays(
    @Query({ schema: listHolidaysQuerySchema }) query: ListHolidaysQuery,
  ) {
    return this.schedules.listHolidays(query);
  }

  @Post('holidays')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.CREATED)
  createHoliday(
    @Body({ schema: createHolidaySchema }) body: CreateHolidayInput,
  ) {
    return this.schedules.createHoliday(body);
  }

  @Patch('holidays/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  updateHoliday(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateHolidaySchema }) body: UpdateHolidayInput,
  ) {
    return this.schedules.updateHoliday(id, body);
  }
}
```

### `api/src/modules/schedules/schedules.module.ts`

```ts
import { Module } from '@nestjs/common';
import { SchedulesService } from './schedules.service.js';
import { SchedulesController } from './schedules.controller.js';

@Module({
  controllers: [SchedulesController],
  providers: [SchedulesService],
  exports: [SchedulesService],
})
export class SchedulesModule {}
```

### `api/test/schedules.e2e-spec.ts`

```ts
import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import {
  createTestApp,
  loginAs,
  seedPeople,
  type SeededPeople,
  type TokenPairBody,
} from './helpers/create-test-app.js';

/**
 * Schedules e2e (M3 Phase 1): shift-template CRUD, assignment overlap rules,
 * holidays, and the HR-only `schedules:manage` surface. Tokens are reused —
 * 2 logins in beforeAll, well inside the 5/min login throttle.
 */
describe('Schedules (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let hr: TokenPairBody;
  let empA1: TokenPairBody;
  let templateId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (tokens: TokenPairBody) => ({
    Authorization: `Bearer ${tokens.accessToken}`,
  });

  beforeAll(async () => {
    app = await createTestApp();
    people = await seedPeople(app);
    hr = await loginAs(app, people.users.hr.email);
    empA1 = await loginAs(app, people.users.empA1.email);
  }, 60_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('creates a shift template (HR only) and rejects the duplicate name', async () => {
    const body = {
      name: 'Regular (09:00-18:00)',
      startTime: '09:00',
      endTime: '18:00',
      crossesMidnight: false,
      graceMinutes: 10,
      breakMinutes: 60,
      workingDays: [1, 2, 3, 4, 5],
    };
    const created = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(hr))
      .send(body)
      .expect(201);
    expect(created.body).toMatchObject({ name: body.name, startTime: '09:00', active: true });
    templateId = created.body.id as string;

    const dup = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(hr))
      .send(body)
      .expect(409);
    expect(dup.body.code).toBe('SHIFT_TEMPLATE_NAME_TAKEN');
  });

  it('denies non-HR template creation with 403', async () => {
    const res = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(empA1))
      .send({
        name: 'Nope',
        startTime: '09:00',
        endTime: '17:00',
        workingDays: [1],
      })
      .expect(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('returns 404 SHIFT_TEMPLATE_NOT_FOUND for unknown ids', async () => {
    const res = await http()
      .get('/api/v1/schedules/shift-templates/00000000-0000-7000-8000-000000000000')
      .set(bearer(hr))
      .expect(404);
    expect(res.body.code).toBe('SHIFT_TEMPLATE_NOT_FOUND');
  });

  it('assigns a shift and rejects overlapping assignments', async () => {
    const created = await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        shiftTemplateId: templateId,
        effectiveFrom: '2026-02-01',
      })
      .expect(201);
    expect(created.body.effectiveTo).toBeNull();

    // Second open-ended assignment overlaps the first.
    const overlap = await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        shiftTemplateId: templateId,
        effectiveFrom: '2026-03-01',
      })
      .expect(422);
    expect(overlap.body.code).toBe('SCHEDULE_OVERLAP');

    // Ending the first assignment frees a later range.
    await http()
      .patch(`/api/v1/schedules/assignments/${created.body.id}`)
      .set(bearer(hr))
      .send({ effectiveTo: '2026-02-28' })
      .expect(200);
    await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        shiftTemplateId: templateId,
        effectiveFrom: '2026-03-01',
      })
      .expect(201);
  });

  it('allows back-to-back closed ranges (ends Jan 31, starts Feb 1)', async () => {
    await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA2.id,
        shiftTemplateId: templateId,
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-01-31',
      })
      .expect(201);
    await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA2.id,
        shiftTemplateId: templateId,
        effectiveFrom: '2026-02-01',
      })
      .expect(201);
  });

  it('creates an office holiday and rejects the duplicate date', async () => {
    await http()
      .post('/api/v1/schedules/holidays')
      .set(bearer(hr))
      .send({ officeId: people.officeId, date: '2026-01-05', name: 'Founding Day' })
      .expect(201);

    const dup = await http()
      .post('/api/v1/schedules/holidays')
      .set(bearer(hr))
      .send({ officeId: people.officeId, date: '2026-01-05', name: 'Again' })
      .expect(409);
    expect(dup.body.code).toBe('HOLIDAY_DATE_TAKEN');
  });
});
```

## Phase 2 - Domain calculator (write this first, test-first)

### `api/src/modules/attendance/domain/shift-window.ts`

```ts
import { DateTime } from 'luxon';

/**
 * The shift fields the window math needs. Times are local wall-clock times in
 * `timezone`, formatted `HH:mm` (24-hour) — the shape stored in the
 * `ShiftSnapshot` on `AttendanceDay`.
 */
export interface ShiftWindowShift {
  readonly startTime: string;
  readonly endTime: string;
  readonly crossesMidnight: boolean;
  readonly graceMinutes: number;
  readonly timezone: string;
}

export interface ShiftWindow {
  readonly start: Date;
  readonly end: Date;
  readonly graceEnd: Date;
  readonly cutoffEnd: Date;
}

function wallClock(workDate: string, time: string, timezone: string): DateTime {
  const dt = DateTime.fromISO(`${workDate}T${time}:00`, { zone: timezone });
  if (!dt.isValid) {
    throw new RangeError(
      `Invalid shift wall-clock time "${workDate}T${time}" in timezone "${timezone}": ${dt.invalidReason ?? 'invalid datetime'}.`,
    );
  }
  return dt;
}

/**
 * Concrete instants for one work date's shift (BR-2): start and grace end on
 * the work date; end (and the absence/incomplete cutoff, end + cutoff) roll
 * to the next local day for overnight shifts. Throws `RangeError` on bad
 * reference data — a corrupt snapshot must fail loudly, never silently land
 * on the wrong day.
 */
export function shiftWindow(
  workDate: string,
  shift: ShiftWindowShift,
  cutoffMinutes: number,
): ShiftWindow {
  const start = wallClock(workDate, shift.startTime, shift.timezone);
  const endDate = shift.crossesMidnight
    ? start.plus({ days: 1 }).toISODate()
    : workDate;
  if (!endDate) throw new RangeError('Could not compute the shift end date.');
  const end = wallClock(endDate, shift.endTime, shift.timezone);

  return {
    start: start.toJSDate(),
    end: end.toJSDate(),
    graceEnd: start.plus({ minutes: shift.graceMinutes }).toJSDate(),
    cutoffEnd: end.plus({ minutes: cutoffMinutes }).toJSDate(),
  };
}
```

### `api/src/modules/attendance/domain/shift-window.spec.ts`

```ts
import { DateTime } from 'luxon';
import { shiftWindow, type ShiftWindowShift } from './shift-window.js';

const dayShift: ShiftWindowShift = {
  startTime: '09:00',
  endTime: '18:00',
  crossesMidnight: false,
  graceMinutes: 10,
  timezone: 'Asia/Manila',
};

const nightShift: ShiftWindowShift = {
  startTime: '22:00',
  endTime: '06:00',
  crossesMidnight: true,
  graceMinutes: 0,
  timezone: 'Asia/Manila',
};

describe('shiftWindow', () => {
  it('computes a same-day window in the office timezone', () => {
    const w = shiftWindow('2026-01-05', dayShift, 120);
    // 09:00 Manila (UTC+8) = 01:00Z; 18:00 = 10:00Z; cutoff +120m = 12:00Z.
    expect(w.start.toISOString()).toBe('2026-01-05T01:00:00.000Z');
    expect(w.end.toISOString()).toBe('2026-01-05T10:00:00.000Z');
    expect(w.graceEnd.toISOString()).toBe('2026-01-05T01:10:00.000Z');
    expect(w.cutoffEnd.toISOString()).toBe('2026-01-05T12:00:00.000Z');
  });

  it('rolls an overnight shift end to the next local day', () => {
    const w = shiftWindow('2026-01-05', nightShift, 60);
    expect(w.start.toISOString()).toBe('2026-01-05T14:00:00.000Z'); // Mon 22:00 Manila
    expect(w.end.toISOString()).toBe('2026-01-05T22:00:00.000Z'); // Tue 06:00 Manila
    expect(w.cutoffEnd.toISOString()).toBe('2026-01-05T23:00:00.000Z');
  });

  it('throws RangeError for an invalid timezone', () => {
    expect(() =>
      shiftWindow('2026-01-05', { ...dayShift, timezone: 'Mars/Olympus' }, 120),
    ).toThrow(RangeError);
  });

  it('throws RangeError for a malformed time', () => {
    expect(() =>
      shiftWindow('2026-01-05', { ...dayShift, startTime: '9am' }, 120),
    ).toThrow(RangeError);
  });

  it('keeps instants sane across a DST zone (America/New_York)', () => {
    const w = shiftWindow(
      '2026-03-09', // day after US spring-forward
      { ...dayShift, timezone: 'America/New_York' },
      0,
    );
    expect(DateTime.fromJSDate(w.start, { zone: 'America/New_York' }).hour).toBe(9);
    expect(DateTime.fromJSDate(w.end, { zone: 'America/New_York' }).hour).toBe(18);
  });
});
```

### `api/src/modules/attendance/domain/attendance-calculator.ts`

```ts
import { shiftWindow, type ShiftWindowShift } from './shift-window.js';

export type DayStatus =
  | 'present'
  | 'late'
  | 'absent'
  | 'on_leave'
  | 'holiday'
  | 'incomplete';

export interface CalculatorPunch {
  readonly type: 'in' | 'out';
  readonly occurredAt: Date;
}

export interface AttendanceDayResult {
  readonly firstIn: Date | null;
  readonly lastOut: Date | null;
  readonly workedMinutes: number;
  readonly lateMinutes: number;
  readonly status: DayStatus;
}

export interface CalculateAttendanceDayInput {
  readonly punches: CalculatorPunch[];
  readonly shift: ShiftWindowShift;
  readonly workDate: string;
  readonly isHoliday: boolean;
  readonly isOnLeave: boolean;
  readonly now: Date;
  readonly cutoffMinutes: number;
}

const minuteMs = 60_000;

/**
 * Pure derivation of one `AttendanceDay` from its punches (FR-ATT-4, BR-3/4/5).
 * Total and order-independent: punches are sorted internally and paired with
 * a defensive state machine, so the same punch set always yields the same
 * result no matter how it was produced (self-service punches are always a
 * clean in/out alternation; HR adjustments may not be — see plan §5.1).
 *
 * - Worked minutes = sum of closed sessions, floored per session. A trailing
 *   open session contributes 0. Unpaid breaks are punches; `breakMinutes` is
 *   informational in the MVP and ignored here.
 * - Late minutes are measured from shift start (not grace end) and are 0
 *   unless the excess over start exceeds grace (scenario 2: 09:11 vs 09:00
 *   start + 10 grace → late 11).
 * - Status precedence: holiday > on_leave > absent (no punches after cutoff)
 *   > incomplete (open session after cutoff) > late > present.
 *
 * Note: "no punches before cutoff" also derives `absent` here as a pure
 * value; the service layer simply never persists an empty day before the
 * cutoff instant (days are created by a punch, or by the nightly job once
 * due).
 */
export function calculateAttendanceDay(
  input: CalculateAttendanceDayInput,
): AttendanceDayResult {
  const window = shiftWindow(input.workDate, input.shift, input.cutoffMinutes);

  const sorted = [...input.punches].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
  );

  let firstIn: Date | null = null;
  let lastOut: Date | null = null;
  let workedMinutes = 0;
  let open: Date | null = null;

  for (const punch of sorted) {
    if (punch.type === 'in') {
      if (open === null) {
        open = punch.occurredAt;
        if (firstIn === null) firstIn = punch.occurredAt;
      }
      // `in` while a session is open: ignored — first `in` wins.
    } else if (open !== null) {
      workedMinutes += Math.floor(
        (punch.occurredAt.getTime() - open.getTime()) / minuteMs,
      );
      lastOut = punch.occurredAt;
      open = null;
    }
    // `out` with no open session: ignored.
  }

  let lateMinutes = 0;
  if (firstIn !== null) {
    const diffMinutes = Math.floor(
      (firstIn.getTime() - window.start.getTime()) / minuteMs,
    );
    if (diffMinutes > input.shift.graceMinutes) lateMinutes = diffMinutes;
  }

  const pastCutoff = input.now.getTime() > window.cutoffEnd.getTime();

  let status: DayStatus;
  if (input.isHoliday) status = 'holiday';
  else if (input.isOnLeave) status = 'on_leave';
  else if (sorted.length === 0) status = 'absent';
  else if (pastCutoff && open !== null) status = 'incomplete';
  else if (lateMinutes > 0) status = 'late';
  else status = 'present';

  return { firstIn, lastOut, workedMinutes, lateMinutes, status };
}
```

### `api/src/modules/attendance/domain/attendance-calculator.spec.ts`

```ts
import { DateTime } from 'luxon';
import {
  calculateAttendanceDay,
  type CalculatorPunch,
  type CalculateAttendanceDayInput,
} from './attendance-calculator.js';
import type { ShiftWindowShift } from './shift-window.js';

/** Instant for a Manila-local wall time on/around Mon 2026-01-05. */
function t(localIso: string): Date {
  const dt = DateTime.fromISO(localIso, { zone: 'Asia/Manila' });
  if (!dt.isValid) throw new Error(`bad test time ${localIso}`);
  return dt.toJSDate();
}

const pun = (type: 'in' | 'out', localIso: string): CalculatorPunch => ({
  type,
  occurredAt: t(localIso),
});

const dayShift: ShiftWindowShift = {
  startTime: '09:00',
  endTime: '18:00',
  crossesMidnight: false,
  graceMinutes: 10,
  timezone: 'Asia/Manila',
};

const nightShift: ShiftWindowShift = {
  startTime: '22:00',
  endTime: '06:00',
  crossesMidnight: true,
  graceMinutes: 0,
  timezone: 'Asia/Manila',
};

function calc(
  overrides: Partial<CalculateAttendanceDayInput>,
): ReturnType<typeof calculateAttendanceDay> {
  return calculateAttendanceDay({
    punches: [],
    shift: dayShift,
    workDate: '2026-01-05',
    isHoliday: false,
    isOnLeave: false,
    now: t('2026-01-05T19:00'),
    cutoffMinutes: 120,
    ...overrides,
  });
}

describe('calculateAttendanceDay', () => {
  it('on time: present, full worked minutes', () => {
    const r = calc({
      punches: [pun('in', '2026-01-05T09:00'), pun('out', '2026-01-05T18:00')],
    });
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(540);
    expect(r.lateMinutes).toBe(0);
    expect(r.firstIn?.toISOString()).toBe('2026-01-05T01:00:00.000Z');
    expect(r.lastOut?.toISOString()).toBe('2026-01-05T10:00:00.000Z');
  });

  it('clock-in exactly at grace end is still present', () => {
    const r = calc({
      punches: [pun('in', '2026-01-05T09:10'), pun('out', '2026-01-05T18:00')],
    });
    expect(r.status).toBe('present');
    expect(r.lateMinutes).toBe(0);
    expect(r.workedMinutes).toBe(530);
  });

  it('clock-in one minute past grace is late, measured from shift start', () => {
    const r = calc({
      punches: [pun('in', '2026-01-05T09:11'), pun('out', '2026-01-05T18:00')],
    });
    expect(r.status).toBe('late');
    expect(r.lateMinutes).toBe(11);
  });

  it('early arrival counts worked time from the actual clock-in', () => {
    const r = calc({
      punches: [pun('in', '2026-01-05T08:20'), pun('out', '2026-01-05T18:00')],
    });
    expect(r.status).toBe('present');
    expect(r.lateMinutes).toBe(0);
    expect(r.workedMinutes).toBe(580);
  });

  it('overnight shift: one day, present, ≈8h05m worked', () => {
    const r = calc({
      shift: nightShift,
      punches: [pun('in', '2026-01-05T21:58'), pun('out', '2026-01-06T06:03')],
      now: t('2026-01-06T07:00'),
    });
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(485);
    expect(r.lateMinutes).toBe(0);
  });

  it('multiple sessions: worked is the sum, break gap excluded', () => {
    const r = calc({
      punches: [
        pun('in', '2026-01-05T09:00'),
        pun('out', '2026-01-05T12:00'),
        pun('in', '2026-01-05T13:00'),
        pun('out', '2026-01-05T18:00'),
      ],
    });
    expect(r.workedMinutes).toBe(180 + 300);
    expect(r.status).toBe('present');
  });

  it('open session before cutoff: in-progress status, open session not worked', () => {
    const r = calc({
      punches: [pun('in', '2026-01-05T09:00')],
      now: t('2026-01-05T10:00'),
    });
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(0);
    expect(r.lastOut).toBeNull();
  });

  it('open session after cutoff: incomplete', () => {
    const r = calc({
      punches: [pun('in', '2026-01-05T09:00')],
      now: t('2026-01-05T20:01'), // cutoff = 18:00 + 120m = 20:00
    });
    expect(r.status).toBe('incomplete');
  });

  it('late open session before cutoff stays late, not incomplete', () => {
    const r = calc({
      punches: [pun('in', '2026-01-05T09:30')],
      now: t('2026-01-05T10:00'),
    });
    expect(r.status).toBe('late');
    expect(r.lateMinutes).toBe(30);
  });

  it('no punches before cutoff derives absent as a pure value', () => {
    const r = calc({ punches: [], now: t('2026-01-05T10:00') });
    expect(r.status).toBe('absent');
    expect(r.workedMinutes).toBe(0);
    expect(r.firstIn).toBeNull();
  });

  it('no punches after cutoff: absent', () => {
    const r = calc({ punches: [], now: t('2026-01-05T23:00') });
    expect(r.status).toBe('absent');
  });

  it('holiday with punches: status holiday, worked still computed', () => {
    const r = calc({
      isHoliday: true,
      punches: [pun('in', '2026-01-05T09:00'), pun('out', '2026-01-05T12:00')],
    });
    expect(r.status).toBe('holiday');
    expect(r.workedMinutes).toBe(180);
  });

  it('holiday without punches: holiday, zero worked', () => {
    const r = calc({ isHoliday: true, punches: [], now: t('2026-01-05T23:00') });
    expect(r.status).toBe('holiday');
    expect(r.workedMinutes).toBe(0);
  });

  it('approved leave with punches: on_leave, worked still computed', () => {
    const r = calc({
      isOnLeave: true,
      punches: [pun('in', '2026-01-05T09:00'), pun('out', '2026-01-05T18:00')],
    });
    expect(r.status).toBe('on_leave');
    expect(r.workedMinutes).toBe(540);
  });

  it('approved leave without punches: on_leave', () => {
    const r = calc({ isOnLeave: true, punches: [], now: t('2026-01-05T23:00') });
    expect(r.status).toBe('on_leave');
  });

  it('holiday outranks leave (precedence)', () => {
    const r = calc({ isHoliday: true, isOnLeave: true, punches: [] });
    expect(r.status).toBe('holiday');
  });

  it('defensive pairing: in,in,out,out counts one session and does not throw', () => {
    const r = calc({
      punches: [
        pun('in', '2026-01-05T09:00'),
        pun('in', '2026-01-05T09:05'),
        pun('out', '2026-01-05T18:00'),
        pun('out', '2026-01-05T18:05'),
      ],
    });
    expect(r.workedMinutes).toBe(540);
    expect(r.status).toBe('present');
  });

  it('is order-independent', () => {
    const a = calc({
      punches: [pun('in', '2026-01-05T09:00'), pun('out', '2026-01-05T18:00')],
    });
    const b = calc({
      punches: [pun('out', '2026-01-05T18:00'), pun('in', '2026-01-05T09:00')],
    });
    expect(b).toEqual(a);
  });
});
```

## Phase 3 - Punching path

### `api/src/modules/attendance/attendance.schema.ts`

```ts
import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';

export const uuidSchema = z.uuid();

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm (24-hour)');

const idempotencyKeySchema = z.string().trim().min(1).max(100);

// Employee punches are server-time only (plan §1.2): the client sends a key,
// never a timestamp. Explicit occurredAt exists only on HR adjustment.
export const clockPunchSchema = z.strictObject({
  idempotencyKey: idempotencyKeySchema,
});

export const adjustPunchSchema = z
  .strictObject({
    employeeId: uuidSchema,
    type: z.enum(['in', 'out']),
    occurredAt: z.iso.datetime({ offset: true }),
    workDate: dateSchema,
    reason: z.string().trim().min(1).max(500),
    idempotencyKey: idempotencyKeySchema,
  })
  .refine((v) => !Number.isNaN(Date.parse(v.occurredAt)), 'Invalid occurredAt');

export const listDaysQuerySchema = paginationQuerySchema
  .extend({
    employeeId: uuidSchema.optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
  })
  .refine((v) => v.from === undefined || v.to === undefined || v.from <= v.to, {
    message: 'from must be on or before to',
  });

export const listPunchesQuerySchema = paginationQuerySchema.extend({
  employeeId: uuidSchema.optional(),
  workDate: dateSchema.optional(),
});

// Response schemas. Snapshot times are normalized to HH:mm by the mapper
// (stored snapshots keep HH:mm; the pg/time codec outputs HH:mm:ss).
export const shiftSnapshotResponseSchema = z.object({
  shiftTemplateId: uuidSchema,
  name: z.string(),
  startTime: timeSchema,
  endTime: timeSchema,
  crossesMidnight: z.boolean(),
  graceMinutes: z.number().int(),
  breakMinutes: z.number().int(),
  timezone: z.string(),
});

export const punchResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  type: z.enum(['in', 'out']),
  occurredAt: z.string(),
  workDate: dateSchema,
  source: z.enum(['web', 'adjustment', 'correction']),
  idempotencyKey: z.string(),
  reason: z.string().nullable(),
  adjustedById: uuidSchema.nullable(),
  createdAt: z.string(),
});

export const attendanceDayResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  workDate: dateSchema,
  shift: shiftSnapshotResponseSchema,
  firstIn: z.string().nullable(),
  lastOut: z.string().nullable(),
  workedMinutes: z.number().int(),
  lateMinutes: z.number().int(),
  status: z.enum(['present', 'late', 'absent', 'on_leave', 'holiday', 'incomplete']),
  locked: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const clockResponseSchema = z.object({
  punch: punchResponseSchema,
  day: attendanceDayResponseSchema,
});

export type ClockPunchInput = z.infer<typeof clockPunchSchema>;
export type AdjustPunchInput = z.infer<typeof adjustPunchSchema>;
export type ListDaysQuery = z.infer<typeof listDaysQuerySchema>;
export type ListPunchesQuery = z.infer<typeof listPunchesQuerySchema>;
```

### `api/src/modules/attendance/attendance.events.ts`

```ts
/**
 * Domain events emitted by the attendance module AFTER the punch transaction
 * commits (modules AGENTS.md pattern). No listeners exist in M3 — these are
 * the seams M4 (leave recompute already calls AttendanceService directly) and
 * Phase 2 (corrections/notifications) will subscribe to. Listener failures
 * are swallowed + logged by the emitter and never fail a committed punch.
 */

export interface PunchRecordedPayload {
  readonly punchId: string;
  readonly employeeId: string;
  readonly workDate: string;
}

export interface AdjustmentRecordedPayload {
  readonly punchId: string;
  readonly employeeId: string;
  readonly workDate: string;
  readonly adjustedById: string;
}
```

### `api/src/modules/attendance/employee-lock.ts`

```ts
import type { DbTransaction } from '../audit/audit.service.js';

/**
 * Per-employee transaction-scoped advisory lock (plan §4.1). Taking it first
 * inside every punch/assignment/nightly transaction serializes all writes for
 * one employee, so the open-session check and the insert cannot race.
 *
 * Keyed identically in the schedules module (`schedules.service.ts`) so an
 * HR assignment write and an employee punch for the same employee serialize
 * against each other. Raw SQL is confined to this helper (and its schedules
 * twin) — the documented exception to the no-raw-SQL rule in
 * `src/database/AGENTS.md`, alongside the health indicator.
 */
export async function lockEmployee(
  tx: DbTransaction,
  employeeId: string,
): Promise<void> {
  const plan = tx.raw
    .sql`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext('oas_attendance'), hashtext(${employeeId})) AS locked) AS lock_subquery`
    .returnsRow({ ok: 'pg/int4@1' })
    .build();
  await tx.query(plan);
}
```

### `api/src/modules/attendance/attendance.service.ts`

```ts
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, or } from '@prisma/orm-postgres/orm-client';
import { DateTime } from 'luxon';
import { PrismaService } from '../../database/prisma.service.js';
import { DomainException } from '../../common/errors/domain.exception.js';
import {
  paginatedResult,
  resolvePagination,
  type PaginatedResult,
} from '../../common/pagination/pagination.js';
import { ClockService } from '../../common/time/clock.service.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { ScopeService, type Scope } from '../access/scope.service.js';
import type { DbTransaction } from '../audit/audit.service.js';
import {
  SchedulesService,
  type ResolvedSchedule,
  type ShiftSnapshotValue,
} from '../schedules/schedules.service.js';
import { lockEmployee } from './employee-lock.js';
import {
  calculateAttendanceDay,
  type DayStatus,
} from './domain/attendance-calculator.js';
import { shiftWindow } from './domain/shift-window.js';
import {
  attendanceDayResponseSchema,
  punchResponseSchema,
  type ListDaysQuery,
  type ListPunchesQuery,
} from './attendance.schema.js';

const notFound = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.NOT_FOUND);
const unprocessable = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.UNPROCESSABLE_ENTITY);
const conflict = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.CONFLICT);

/** ISO weekday (Mon=1..Sun=7) of a `yyyy-MM-dd` work date, zone-independent. */
export function isoWeekday(workDate: string): number {
  return DateTime.fromISO(workDate, { zone: 'utc' }).weekday;
}

export interface PunchRow {
  readonly id: string;
  readonly employeeId: string;
  readonly type: 'in' | 'out';
  readonly occurredAt: Date;
  readonly workDate: string;
  readonly source: string;
  readonly idempotencyKey: string;
  readonly reason: string | null;
  readonly adjustedById: string | null;
  readonly createdAt: Date;
}

export interface AttendanceDayRow {
  readonly id: string;
  readonly employeeId: string;
  readonly workDate: string;
  readonly shift: unknown;
  readonly firstIn: Date | null;
  readonly lastOut: Date | null;
  readonly workedMinutes: number;
  readonly lateMinutes: number;
  readonly status: string;
  readonly locked: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scopes: ScopeService,
    private readonly schedules: SchedulesService,
    private readonly clock: ClockService,
    private readonly config: ConfigService,
  ) {}

  cutoffMinutes(): number {
    return this.config.get<number>('ATTENDANCE_CUTOFF_MINUTES', 120) ?? 120;
  }

  // ── Scoped reads ─────────────────────────────────────────────────────────

  async listDays(
    actor: AuthenticatedActor,
    query: ListDaysQuery,
  ): Promise<PaginatedResult<unknown>> {
    const visibleIds = await this.visibleEmployeeIds(actor);
    let q = this.prisma.db.orm.public.AttendanceDay;
    if (visibleIds !== null) q = q.where((d) => d.employeeId.in(visibleIds));
    if (query.employeeId) q = q.where({ employeeId: query.employeeId });
    if (query.from) q = q.where((d) => d.workDate.gte(query.from as string));
    if (query.to) q = q.where((d) => d.workDate.lte(query.to as string));
    const page = resolvePagination(query);
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((d) => d.workDate.desc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapDay), total.n, page);
  }

  async getDay(actor: AuthenticatedActor, employeeId: string, workDate: string) {
    const employee = await this.prisma.db.orm.public.Employee.first({ id: employeeId });
    if (!employee || !this.isVisible(this.scopes.forActor(actor), employee)) {
      // 404, not 403 — existence stays hidden (scenario 7).
      throw notFound('ATTENDANCE_DAY_NOT_FOUND', 'Attendance day not found.');
    }
    const day = await this.prisma.db.orm.public.AttendanceDay.first({
      employeeId,
      workDate,
    });
    if (!day) throw notFound('ATTENDANCE_DAY_NOT_FOUND', 'Attendance day not found.');
    return mapDay(day);
  }

  async listPunches(
    actor: AuthenticatedActor,
    query: ListPunchesQuery,
  ): Promise<PaginatedResult<unknown>> {
    const visibleIds = await this.visibleEmployeeIds(actor);
    let q = this.prisma.db.orm.public.Punch;
    if (visibleIds !== null) q = q.where((p) => p.employeeId.in(visibleIds));
    if (query.employeeId) q = q.where({ employeeId: query.employeeId });
    if (query.workDate) q = q.where({ workDate: query.workDate });
    const page = resolvePagination(query);
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((p) => p.occurredAt.asc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapPunch), total.n, page);
  }

  // ── Recompute (single path used by punches, nightly, and M4 leave) ──────

  /**
   * Re-derives one `AttendanceDay` from its punches inside the caller's
   * transaction. Callers must already hold the per-employee lock.
   *
   * Snapshot rule (BR-7): an existing day keeps its stored snapshot; only a
   * newly created day captures `snapshotFor(schedule)`. `isOnLeave` is always
   * false in M3 — M4 resolves it from approved leave (plan §1.5).
   */
  async recomputeDay(
    tx: DbTransaction,
    employeeId: string,
    workDate: string,
    schedule: ResolvedSchedule | null,
    now: Date = this.clock.now(),
  ) {
    const existing = await tx.orm.public.AttendanceDay.first({ employeeId, workDate });
    const snapshot: ShiftSnapshotValue = existing
      ? normalizeSnapshot(existing.shift)
      : schedule
        ? this.schedules.snapshotFor(schedule)
        : (() => {
            throw unprocessable(
              'NO_SCHEDULE_FOR_DATE',
              'No scheduled shift covers this date.',
            );
          })();

    const employee = await tx.orm.public.Employee.first({ id: employeeId });
    const officeId = schedule?.officeId ?? employee?.officeId;
    const isHoliday = officeId
      ? await this.schedules.isHoliday(tx, officeId, workDate)
      : false;

    const punchRows = await tx.orm.public.Punch.where({ employeeId, workDate })
      .orderBy((p) => p.occurredAt.asc())
      .orderBy((p) => p.createdAt.asc())
      .all();

    const result = calculateAttendanceDay({
      punches: punchRows.map((p) => ({
        type: p.type as 'in' | 'out',
        occurredAt: p.occurredAt,
      })),
      shift: {
        startTime: snapshot.startTime,
        endTime: snapshot.endTime,
        crossesMidnight: snapshot.crossesMidnight,
        graceMinutes: snapshot.graceMinutes,
        timezone: snapshot.timezone,
      },
      workDate,
      isHoliday,
      isOnLeave: false, // M4 seam: approved-leave lookup lands with the leave module
      now,
      cutoffMinutes: this.cutoffMinutes(),
    });

    const fields = {
      firstIn: result.firstIn,
      lastOut: result.lastOut,
      workedMinutes: result.workedMinutes,
      lateMinutes: result.lateMinutes,
      status: result.status as DayStatus,
    };

    if (existing) {
      const updated = await tx.orm.public.AttendanceDay.where({ id: existing.id }).update(fields);
      return mapDay(
        required(updated, () =>
          notFound('ATTENDANCE_DAY_NOT_FOUND', 'Attendance day not found.'),
        ),
      );
    }
    const created = await tx.orm.public.AttendanceDay.create({
      employeeId,
      workDate,
      shift: snapshot,
      ...fields,
    });
    return mapDay(created);
  }

  /**
   * Locked-day write guard (plan §1.5). Rejects when the day itself is locked
   * or a locked/exported pay period covers the work date. The period check is
   * the M3 seam; M5's lock endpoint flips both flags.
   */
  async assertDayWritable(
    tx: DbTransaction,
    employeeId: string,
    workDate: string,
  ): Promise<void> {
    const day = await tx.orm.public.AttendanceDay.first({ employeeId, workDate });
    if (day?.locked) {
      throw conflict('DAY_LOCKED', 'Attendance for this date is locked.');
    }
    const period = await tx.orm.public.PayPeriod.where((p) =>
      and(
        p.startDate.lte(workDate),
        p.endDate.gte(workDate),
        or(p.status.eq('locked'), p.status.eq('exported')),
      ),
    ).first();
    if (period) {
      throw conflict('DAY_LOCKED', 'Attendance for this date is locked.');
    }
  }

  // ── Nightly reconciliation ───────────────────────────────────────────────

  /**
   * For every office, recomputes due scheduled days (local today/yesterday)
   * under the per-employee lock. Days are only created once the shift end +
   * cutoff instant has passed; existing days are recomputed idempotently.
   * Returns how many days were processed.
   */
  async reconcileDueDays(now: Date = this.clock.now()): Promise<number> {
    const offices = await this.prisma.db.orm.public.Office.all();
    let processed = 0;

    for (const office of offices) {
      const local = DateTime.fromJSDate(now, { zone: office.timezone });
      if (!local.isValid) {
        this.logger.warn(
          `Skipping office ${office.id}: invalid timezone "${office.timezone}"`,
        );
        continue;
      }
      const candidateDates = [
        local.toISODate(),
        local.minus({ days: 1 }).toISODate(),
      ].filter((d): d is string => d !== null);

      for (const workDate of candidateDates) {
        const scheduled = await this.schedules.scheduledEmployeesForDate(
          this.prisma.db,
          office.id,
          workDate,
        );
        for (const { employeeId, schedule } of scheduled) {
          const did = await this.prisma.db.transaction(async (tx) => {
            await lockEmployee(tx, employeeId);
            const existing = await tx.orm.public.AttendanceDay.first({
              employeeId,
              workDate,
            });
            if (existing?.locked) return false;
            const window = shiftWindow(
              workDate,
              {
                startTime: schedule.startTime,
                endTime: schedule.endTime,
                crossesMidnight: schedule.crossesMidnight,
                graceMinutes: schedule.graceMinutes,
                timezone: schedule.timezone,
              },
              this.cutoffMinutes(),
            );
            // Never persist an empty day before its cutoff instant (§5.3).
            if (!existing && now.getTime() <= window.cutoffEnd.getTime()) return false;
            await this.recomputeDay(tx, employeeId, workDate, schedule, now);
            return true;
          });
          if (did) processed += 1;
        }
      }
    }
    return processed;
  }

  // ── Scope helpers ────────────────────────────────────────────────────────

  /** Employee ids visible to the actor, or null for `all` (HR). */
  private async visibleEmployeeIds(
    actor: AuthenticatedActor,
  ): Promise<string[] | null> {
    const scope = this.scopes.forActor(actor);
    if (scope.kind === 'all') return null;
    if (scope.kind === 'self') return [scope.actorId];
    const reports = await this.prisma.db.orm.public.Employee.where({
      managerId: scope.actorId,
    }).all();
    return [scope.actorId, ...reports.map((r) => r.id)];
  }

  private isVisible(
    scope: Scope,
    e: { id: string; managerId: string | null },
  ): boolean {
    if (scope.kind === 'all') return true;
    if (scope.kind === 'self') return e.id === scope.actorId;
    return e.id === scope.actorId || e.managerId === scope.actorId;
  }
}

function normalizeSnapshot(raw: unknown): ShiftSnapshotValue {
  const obj = (typeof raw === 'string' ? JSON.parse(raw) : raw) as ShiftSnapshotValue;
  return {
    ...obj,
    startTime: obj.startTime.slice(0, 5),
    endTime: obj.endTime.slice(0, 5),
  };
}

export function mapPunch(row: PunchRow) {
  return punchResponseSchema.parse({
    ...row,
    occurredAt: row.occurredAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  });
}

export function mapDay(row: AttendanceDayRow) {
  return attendanceDayResponseSchema.parse({
    id: row.id,
    employeeId: row.employeeId,
    workDate: row.workDate,
    shift: normalizeSnapshot(row.shift),
    firstIn: row.firstIn ? row.firstIn.toISOString() : null,
    lastOut: row.lastOut ? row.lastOut.toISOString() : null,
    workedMinutes: row.workedMinutes,
    lateMinutes: row.lateMinutes,
    status: row.status,
    locked: row.locked,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function required<T>(row: T | null | undefined, err: () => Error): T {
  if (row == null) throw err();
  return row;
}
```

### `api/src/modules/attendance/punch.service.ts`

```ts
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DateTime } from 'luxon';
import { PrismaService } from '../../database/prisma.service.js';
import { DomainException } from '../../common/errors/domain.exception.js';
import { ClockService } from '../../common/time/clock.service.js';
import { workDate } from '../../common/time/work-date.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { AuditService, type DbTransaction } from '../audit/audit.service.js';
import { SchedulesService } from '../schedules/schedules.service.js';
import {
  AttendanceService,
  isoWeekday,
  mapDay,
  mapPunch,
  type PunchRow,
} from './attendance.service.js';
import { lockEmployee } from './employee-lock.js';
import type {
  AdjustmentRecordedPayload,
  PunchRecordedPayload,
} from './attendance.events.js';
import type { AdjustPunchInput, ClockPunchInput } from './attendance.schema.js';

const unprocessable = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.UNPROCESSABLE_ENTITY);
const conflict = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.CONFLICT);
const notFound = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.NOT_FOUND);

/**
 * Punch writes (FR-ATT-1/2/3/6). Every path is one transaction that starts
 * with the per-employee advisory lock, checks idempotency replay first, then
 * the locked-day guard, then schedule/open-session rules — and recomputes the
 * day in the same tx. Domain events fire only after commit.
 */
@Injectable()
export class PunchService {
  private readonly logger = new Logger(PunchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly schedules: SchedulesService,
    private readonly attendance: AttendanceService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly emitter: EventEmitter2,
  ) {}

  async clockIn(actor: AuthenticatedActor, input: ClockPunchInput) {
    const result = await this.punch(actor, 'in', input.idempotencyKey);
    await this.emit('punch.recorded', {
      punchId: result.punch.id,
      employeeId: actor.employeeId,
      workDate: result.punch.workDate,
    } satisfies PunchRecordedPayload);
    return result;
  }

  async clockOut(actor: AuthenticatedActor, input: ClockPunchInput) {
    const result = await this.punch(actor, 'out', input.idempotencyKey);
    await this.emit('punch.recorded', {
      punchId: result.punch.id,
      employeeId: actor.employeeId,
      workDate: result.punch.workDate,
    } satisfies PunchRecordedPayload);
    return result;
  }

  async adjust(actor: AuthenticatedActor, input: AdjustPunchInput) {
    const employeeId = input.employeeId;
    const occurredAt = new Date(input.occurredAt);
    const result = await this.prisma.db.transaction(async (tx) => {
      await lockEmployee(tx, employeeId);

      const replay = await tx.orm.public.Punch.first({
        employeeId,
        idempotencyKey: input.idempotencyKey,
      });
      if (replay) return this.replayResult(tx, replay, this.clock.now());

      const employee = await tx.orm.public.Employee.first({ id: employeeId });
      if (!employee) {
        throw unprocessable('EMPLOYEE_NOT_FOUND', 'Employee not found.');
      }

      const schedule = await this.schedules.resolveSchedule(
        tx,
        employeeId,
        input.workDate,
      );
      const existingDay = await tx.orm.public.AttendanceDay.first({
        employeeId,
        workDate: input.workDate,
      });
      const weekdayWorking =
        schedule !== null &&
        schedule.workingDays.includes(isoWeekday(input.workDate));
      if (!weekdayWorking && !existingDay) {
        throw unprocessable(
          'NO_SCHEDULE_FOR_DATE',
          'No scheduled shift covers this date.',
        );
      }

      await this.attendance.assertDayWritable(tx, employeeId, input.workDate);

      const punch = await tx.orm.public.Punch.create({
        employeeId,
        type: input.type,
        occurredAt,
        workDate: input.workDate,
        source: 'adjustment',
        idempotencyKey: input.idempotencyKey,
        reason: input.reason,
        adjustedById: actor.employeeId,
      });

      await this.audit.record(tx, {
        actorId: actor.employeeId,
        action: 'punch.adjusted',
        entity: 'punch',
        entityId: punch.id,
        after: {
          type: punch.type,
          occurredAt: occurredAt.toISOString(),
          workDate: input.workDate,
          reason: input.reason,
        },
      });

      const day = await this.attendance.recomputeDay(
        tx,
        employeeId,
        input.workDate,
        schedule,
        occurredAt,
      );
      return { punch: mapPunch(punch), day };
    });

    await this.emit('adjustment.recorded', {
      punchId: result.punch.id,
      employeeId,
      workDate: result.punch.workDate,
      adjustedById: actor.employeeId,
    } satisfies AdjustmentRecordedPayload);
    return result;
  }

  // ── Internals ────────────────────────────────────────────────────────────

  private async punch(
    actor: AuthenticatedActor,
    type: 'in' | 'out',
    idempotencyKey: string,
  ) {
    const employeeId = actor.employeeId;
    const now = this.clock.now();

    return this.prisma.db.transaction(async (tx) => {
      await lockEmployee(tx, employeeId);

      // Idempotency replay precedes every other rule (locked days included):
      // a replay writes nothing and returns the original result.
      const replay = await tx.orm.public.Punch.first({
        employeeId,
        idempotencyKey,
      });
      if (replay) return this.replayResult(tx, replay, now);

      const employee = await tx.orm.public.Employee.first({ id: employeeId });
      if (!employee) throw notFound('EMPLOYEE_NOT_FOUND', 'Employee not found.');
      const office = await tx.orm.public.Office.first({ id: employee.officeId });
      if (!office) throw unprocessable('OFFICE_NOT_FOUND', 'Office not found.');

      const latest = await tx.orm.public.Punch.where({ employeeId })
        .orderBy((p) => p.occurredAt.desc())
        .orderBy((p) => p.createdAt.desc())
        .first();
      const openSession = latest?.type === 'in' ? latest : null;

      let workDateValue: string;
      let schedule: Awaited<ReturnType<SchedulesService['resolveSchedule']>>;

      if (type === 'in') {
        const resolvedForIn = await this.resolveScheduleForClockIn(
          tx,
          employeeId,
          office.timezone,
          now,
        );
        workDateValue = resolvedForIn.workDate;
        schedule = resolvedForIn.resolved;
        // Locked check precedes the open-session check (plan §4.2 order).
        await this.attendance.assertDayWritable(tx, employeeId, workDateValue);
        if (openSession) {
          throw conflict(
            'OPEN_SESSION_EXISTS',
            'You already have an open clock-in session.',
          );
        }
      } else {
        if (!openSession) {
          throw conflict('NO_OPEN_SESSION', 'You have no open clock-in session.');
        }
        // Overnight clock-out belongs to the session's start date (BR-2).
        workDateValue = openSession.workDate;
        schedule = await this.schedules.resolveSchedule(
          tx,
          employeeId,
          workDateValue,
        );
        await this.attendance.assertDayWritable(tx, employeeId, workDateValue);
        if (now.getTime() < openSession.occurredAt.getTime()) {
          throw unprocessable(
            'PUNCH_OUT_OF_ORDER',
            'Clock-out cannot precede the open clock-in.',
          );
        }
      }

      const punch = await tx.orm.public.Punch.create({
        employeeId,
        type,
        occurredAt: now,
        workDate: workDateValue,
        source: 'web',
        idempotencyKey,
        reason: null,
        adjustedById: null,
      });

      const day = await this.attendance.recomputeDay(
        tx,
        employeeId,
        workDateValue,
        schedule,
        now,
      );
      return { punch: mapPunch(punch), day };
    });
  }

  /**
   * `workDate()` needs a shift before the date is known: try the assignments
   * covering local today, then yesterday (overnight tail), compute the work
   * date, then re-resolve for that exact date and validate the weekday.
   */
  private async resolveScheduleForClockIn(
    tx: DbTransaction,
    employeeId: string,
    timezone: string,
    now: Date,
  ) {
    const local = DateTime.fromJSDate(now, { zone: timezone });
    const localToday = local.toISODate();
    const localYesterday = local.minus({ days: 1 }).toISODate();
    if (!localToday || !localYesterday) {
      throw unprocessable('NO_SCHEDULE_FOR_DATE', 'No scheduled shift covers this date.');
    }

    let candidate: Awaited<ReturnType<SchedulesService['resolveSchedule']>> = null;
    for (const date of [localToday, localYesterday]) {
      candidate = await this.schedules.resolveSchedule(tx, employeeId, date);
      if (candidate) break;
    }
    if (!candidate) {
      throw unprocessable('NO_SCHEDULE_FOR_DATE', 'No scheduled shift covers this date.');
    }

    const wd = workDate(now, timezone, {
      startTime: candidate.startTime,
      endTime: candidate.endTime,
      crossesMidnight: candidate.crossesMidnight,
    });

    const resolved = await this.schedules.resolveSchedule(tx, employeeId, wd);
    if (!resolved || !resolved.workingDays.includes(isoWeekday(wd))) {
      throw unprocessable('NO_SCHEDULE_FOR_DATE', 'No scheduled shift covers this date.');
    }
    return { workDate: wd, resolved };
  }

  private async replayResult(tx: DbTransaction, replay: PunchRow, now: Date) {
    const dayRow = await tx.orm.public.AttendanceDay.first({
      employeeId: replay.employeeId,
      workDate: replay.workDate,
    });
    if (dayRow) return { punch: mapPunch(replay), day: mapDay(dayRow) };
    const schedule = await this.schedules.resolveSchedule(
      tx,
      replay.employeeId,
      replay.workDate,
    );
    const day = await this.attendance.recomputeDay(
      tx,
      replay.employeeId,
      replay.workDate,
      schedule,
      now,
    );
    return { punch: mapPunch(replay), day };
  }

  /** Post-commit domain event; failures are logged, never fail the punch. */
  private async emit(
    event: string,
    payload: PunchRecordedPayload | AdjustmentRecordedPayload,
  ): Promise<void> {
    try {
      await this.emitter.emitAsync(event, payload);
    } catch (err) {
      this.logger.warn(
        `Failed to emit ${event} for punch ${payload.punchId}: ${String(err)}`,
      );
    }
  }
}
```

### `api/src/modules/attendance/attendance.controller.ts`

```ts
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentActor } from '../../common/decorators/current-actor.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { AttendanceService } from './attendance.service.js';
import { PunchService } from './punch.service.js';
import {
  adjustPunchSchema,
  clockPunchSchema,
  dateSchema,
  listDaysQuerySchema,
  listPunchesQuerySchema,
  uuidSchema,
  type AdjustPunchInput,
  type ClockPunchInput,
  type ListDaysQuery,
  type ListPunchesQuery,
} from './attendance.schema.js';

@Controller('attendance')
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly punches: PunchService,
  ) {}

  @Post('clock-in')
  @RequirePermission('attendance:punch')
  @HttpCode(HttpStatus.OK)
  clockIn(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: clockPunchSchema }) body: ClockPunchInput,
  ) {
    return this.punches.clockIn(actor, body);
  }

  @Post('clock-out')
  @RequirePermission('attendance:punch')
  @HttpCode(HttpStatus.OK)
  clockOut(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: clockPunchSchema }) body: ClockPunchInput,
  ) {
    return this.punches.clockOut(actor, body);
  }

  @Post('adjustments')
  @RequirePermission('attendance:adjust')
  @HttpCode(HttpStatus.CREATED)
  adjust(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: adjustPunchSchema }) body: AdjustPunchInput,
  ) {
    return this.punches.adjust(actor, body);
  }

  @Get('days')
  @RequirePermission('attendance:read')
  @HttpCode(HttpStatus.OK)
  listDays(
    @CurrentActor() actor: AuthenticatedActor,
    @Query({ schema: listDaysQuerySchema }) query: ListDaysQuery,
  ) {
    return this.attendance.listDays(actor, query);
  }

  @Get('days/:employeeId/:workDate')
  @RequirePermission('attendance:read')
  @HttpCode(HttpStatus.OK)
  getDay(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('employeeId', { schema: uuidSchema }) employeeId: string,
    @Param('workDate', { schema: dateSchema }) workDate: string,
  ) {
    return this.attendance.getDay(actor, employeeId, workDate);
  }

  @Get('punches')
  @RequirePermission('attendance:read')
  @HttpCode(HttpStatus.OK)
  listPunches(
    @CurrentActor() actor: AuthenticatedActor,
    @Query({ schema: listPunchesQuerySchema }) query: ListPunchesQuery,
  ) {
    return this.attendance.listPunches(actor, query);
  }
}
```

### `api/src/modules/attendance/attendance.module.ts`

```ts
import { Module } from '@nestjs/common';
import { ClockService } from '../../common/time/clock.service.js';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { SchedulesModule } from '../schedules/schedules.module.js';
import { AttendanceService } from './attendance.service.js';
import { AttendanceController } from './attendance.controller.js';
import { PunchService } from './punch.service.js';
import { NightlyReconcileService } from './nightly.service.js';

@Module({
  imports: [AccessModule, AuditModule, SchedulesModule],
  controllers: [AttendanceController],
  providers: [
    AttendanceService,
    PunchService,
    NightlyReconcileService,
    ClockService,
  ],
  // AttendanceService is exported for the M4 leave handler (day recompute);
  // PunchService stays exported for symmetry with future modules that may
  // need a programmatic punch path — remove if unused by then.
  exports: [AttendanceService, PunchService],
})
export class AttendanceModule {}
```

## Phase 4 - Nightly job, seed, fake clock, attendance e2e

### `api/src/modules/attendance/nightly.service.ts`

```ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ClockService } from '../../common/time/clock.service.js';
import { AttendanceService } from './attendance.service.js';

/**
 * Thin cron trigger (modules AGENTS.md pattern): the cron class only runs
 * the guarded reconcile and logs; all logic lives in
 * `AttendanceService.reconcileDueDays`. Runs hourly so overnight shifts and
 * per-office timezones reconcile within an hour of their cutoff instant;
 * the reconcile itself is idempotent per day.
 */
@Injectable()
export class NightlyReconcileService {
  private readonly logger = new Logger(NightlyReconcileService.name);
  private running = false;

  constructor(
    private readonly attendance: AttendanceService,
    private readonly clock: ClockService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async handle(): Promise<void> {
    if (this.running) {
      this.logger.warn('Previous reconciliation still running — skipping this tick.');
      return;
    }
    this.running = true;
    try {
      const processed = await this.attendance.reconcileDueDays(this.clock.now());
      this.logger.log(`Reconciliation processed ${processed} day(s).`);
    } catch (err) {
      this.logger.error(`Reconciliation failed: ${String(err)}`);
    } finally {
      this.running = false;
    }
  }
}
```

### `api/src/database/seed.ts`

```ts
import argon2 from 'argon2';
import { db } from '../../prisma/db.js';

/**
 * Dev seed: one office (+ timezone), two departments, one HR admin, one
 * demo employee, the default day shift template + assignments for both (M3).
 * Idempotent — re-running only fills gaps, never duplicates or resets rows
 * that already exist. Run with `bun run seed`.
 *
 * Overrides (env): SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD (dev only — change
 * before any shared use), SEED_OFFICE_TIMEZONE.
 */
const ADMIN_EMAIL = (
  process.env['SEED_ADMIN_EMAIL'] ?? 'hr@oas.local'
).toLowerCase();
const ADMIN_PASSWORD = process.env['SEED_ADMIN_PASSWORD'] ?? 'ChangeMe123!';
const OFFICE_NAME = 'Head Office';
const OFFICE_TIMEZONE = process.env['SEED_OFFICE_TIMEZONE'] ?? 'Asia/Manila';

const ARGON_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

async function main(): Promise<void> {
  const office =
    (await db.orm.public.Office.where((o) => o.name.eq(OFFICE_NAME)).first()) ??
    (await db.orm.public.Office.create({
      name: OFFICE_NAME,
      timezone: OFFICE_TIMEZONE,
    }));

  const departmentIds = new Map<string, string>();
  for (const name of ['Administration', 'Operations']) {
    const existing = await db.orm.public.Department.where({
      officeId: office.id,
      name,
    }).first();
    const dept =
      existing ??
      (await db.orm.public.Department.create({ name, officeId: office.id }));
    departmentIds.set(name, dept.id);
  }

  const existingAdmin = await db.orm.public.Employee.where((e) =>
    e.email.eq(ADMIN_EMAIL),
  ).first();
  const admin =
    existingAdmin ??
    (await db.orm.public.Employee.create({
      email: ADMIN_EMAIL,
      passwordHash: await argon2.hash(ADMIN_PASSWORD, ARGON_OPTIONS),
      employeeNo: 'HR-001',
      firstName: 'Harriet',
      lastName: 'Reyes',
      role: 'hr',
      status: 'active',
      hireDate: '2026-01-05',
      officeId: office.id,
      departmentId: departmentIds.get('Administration') ?? null,
      managerId: null,
    }));
  if (!existingAdmin) {
    console.log(
      `Seeded HR admin ${ADMIN_EMAIL} (office "${OFFICE_NAME}", tz ${OFFICE_TIMEZONE}).`,
    );
  }

  // Default day shift (M3 demo): Mon–Fri 09:00–18:00, 10 min grace.
  const templateName = 'Regular (09:00-18:00)';
  const template =
    (await db.orm.public.ShiftTemplate.where((t) => t.name.eq(templateName)).first()) ??
    (await db.orm.public.ShiftTemplate.create({
      name: templateName,
      startTime: '09:00:00',
      endTime: '18:00:00',
      crossesMidnight: false,
      graceMinutes: 10,
      breakMinutes: 60,
      workingDays: [1, 2, 3, 4, 5],
      active: true,
    }));

  // Demo employee who can clock in/out out of the box (reports to HR admin).
  const DEMO_EMAIL = 'employee@oas.local';
  const existingDemo = await db.orm.public.Employee.where((e) =>
    e.email.eq(DEMO_EMAIL),
  ).first();
  const demoEmployee =
    existingDemo ??
    (await db.orm.public.Employee.create({
      email: DEMO_EMAIL,
      passwordHash: await argon2.hash(ADMIN_PASSWORD, ARGON_OPTIONS),
      employeeNo: 'EMP-001',
      firstName: 'Demo',
      lastName: 'Employee',
      role: 'employee',
      status: 'active',
      hireDate: '2026-01-05',
      officeId: office.id,
      departmentId: departmentIds.get('Operations') ?? null,
      managerId: admin.id,
    }));
  if (!existingDemo) {
    console.log(`Seeded demo employee ${DEMO_EMAIL} (password: same dev override as admin).`);
  }

  for (const employee of [admin, demoEmployee]) {
    const existingAssignment = await db.orm.public.ScheduleAssignment.first({
      employeeId: employee.id,
    });
    if (!existingAssignment) {
      await db.orm.public.ScheduleAssignment.create({
        employeeId: employee.id,
        shiftTemplateId: template.id,
        effectiveFrom: '2026-01-05',
        effectiveTo: null,
      });
    }
  }
  console.log(`Seeded shift template "${templateName}" + assignments (idempotent).`);
}

main()
  .then(async () => {
    await db.close();
  })
  .catch(async (err) => {
    console.error(err);
    await db.close();
    process.exitCode = 1;
  });
```

### `api/test/helpers/create-test-app.ts`

```ts
import { Test } from '@nestjs/testing';
import {
  RequestMethod,
  StandardSchemaValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { NestNodeApplication, NodeAdapter } from '@nestjs/platform-node';
import request from 'supertest';
import argon2 from 'argon2';
import { assertTestDatabaseUrl, resetTestDatabase } from './test-database.js';

// ⚠️ NO static value imports from src/ in this file: anything reaching
// prisma/db.ts would capture DATABASE_URL at import time (the dev URL),
// before createTestApp() can point it at the test database. Type-only
// imports are fine; runtime src/ imports must stay dynamic (below).

export const TEST_PASSWORD = 'TestPass123!';

const ARGON_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

/** Mutable `ClockService` stand-in for time-travel e2e (M3). */
export interface FakeClock {
  now(): Date;
  /** Set the fake instant from an ISO string (UTC or with offset). */
  set(iso: string): void;
}

export function createFakeClock(initialIso: string): FakeClock {
  let current = new Date(initialIso);
  return {
    now: () => new Date(current),
    set: (iso: string) => {
      current = new Date(iso);
    },
  };
}

export async function createTestApp(options?: {
  clock?: FakeClock;
}): Promise<NestNodeApplication> {
  const testUrl =
    process.env['TEST_DATABASE_URL'] ??
    'postgresql://oas:oas@localhost:5433/oas_test';
  assertTestDatabaseUrl(testUrl);
  process.env['DATABASE_URL'] = testUrl;
  process.env['JWT_ACCESS_SECRET'] ??= 'test-access-secret-for-ci-min-32-chars';
  process.env['JWT_REFRESH_SECRET'] ??=
    'test-refresh-secret-for-ci-min-32-chars';

  await resetTestDatabase(testUrl);

  const { AppModule } = await import('../../src/app.module.js');
  const builder = Test.createTestingModule({
    imports: [AppModule],
  });
  if (options?.clock) {
    const { ClockService } = await import('../../src/common/time/clock.service.js');
    builder.overrideProvider(ClockService).useValue(options.clock);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestNodeApplication>(
    new NodeAdapter(),
  );
  // Mirror main.ts: global validation pipe, `api` prefix, URI versioning.
  // Guards and the AllExceptionsFilter come from AppModule itself.
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.setGlobalPrefix('api', {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  await app.init();
  return app;
}

export interface SeededPerson {
  id: string;
  email: string;
}

export interface SeededPeople {
  officeId: string;
  deptAId: string;
  deptBId: string;
  users: Record<
    'hr' | 'mgrA' | 'mgrB' | 'empA1' | 'empA2' | 'empB1' | 'payroll',
    SeededPerson
  >;
}

/**
 * Seeds one office, two departments and a small org chart:
 * hr <- mgrA <- empA1, empA2 ; hr <- mgrB <- empB1 ; payroll (no reports).
 * All users share TEST_PASSWORD.
 */
export async function seedPeople(
  app: NestNodeApplication,
): Promise<SeededPeople> {
  const { PrismaService } =
    await import('../../src/database/prisma.service.js');
  const db = app.get(PrismaService).db;
  const passwordHash = await argon2.hash(TEST_PASSWORD, ARGON_OPTIONS);

  const office = await db.orm.public.Office.create({
    name: 'Test HQ',
    timezone: 'Asia/Manila',
  });
  const deptA = await db.orm.public.Department.create({
    name: 'Engineering',
    officeId: office.id,
  });
  const deptB = await db.orm.public.Department.create({
    name: 'Operations',
    officeId: office.id,
  });

  const mk = async (
    email: string,
    employeeNo: string,
    role: 'hr' | 'manager' | 'employee' | 'payroll',
    managerId: string | null,
  ) =>
    db.orm.public.Employee.create({
      email,
      passwordHash,
      employeeNo,
      firstName: 'Test',
      lastName: employeeNo,
      role,
      status: 'active',
      hireDate: '2026-01-05',
      officeId: office.id,
      departmentId: deptA.id,
      managerId,
    });

  const hr = await mk('hr@test.local', 'HR-1', 'hr', null);
  const mgrA = await mk('mgr-a@test.local', 'MGR-A', 'manager', hr.id);
  const mgrB = await mk('mgr-b@test.local', 'MGR-B', 'manager', hr.id);
  const empA1 = await mk('emp-a1@test.local', 'EMP-A1', 'employee', mgrA.id);
  const empA2 = await mk('emp-a2@test.local', 'EMP-A2', 'employee', mgrA.id);
  const empB1 = await mk('emp-b1@test.local', 'EMP-B1', 'employee', mgrB.id);
  const payroll = await mk('payroll@test.local', 'PAY-1', 'payroll', null);

  const pack = (u: SeededPerson): SeededPerson => ({
    id: u.id,
    email: u.email,
  });
  return {
    officeId: office.id,
    deptAId: deptA.id,
    deptBId: deptB.id,
    users: {
      hr: pack(hr),
      mgrA: pack(mgrA),
      mgrB: pack(mgrB),
      empA1: pack(empA1),
      empA2: pack(empA2),
      empB1: pack(empB1),
      payroll: pack(payroll),
    },
  };
}

export interface TokenPairBody {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  employee: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
  };
}

/** POST /auth/login and return the token pair (asserts 200). Counts toward the 5/min login throttle — reuse tokens across a suite. */
export async function loginAs(
  app: NestNodeApplication,
  email: string,
  password: string = TEST_PASSWORD,
): Promise<TokenPairBody> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ email, password })
    .expect(200);
  return res.body as TokenPairBody;
}
```

### `api/test/attendance.e2e-spec.ts`

```ts
import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import { DateTime } from 'luxon';
import {
  createFakeClock,
  createTestApp,
  loginAs,
  seedPeople,
  type FakeClock,
  type SeededPeople,
  type TokenPairBody,
} from './helpers/create-test-app.js';

/**
 * Attendance e2e (M3): acceptance scenarios 1–4 and 7, HR adjustment +
 * audit, nightly reconciliation, the locked-period seam, and parallel
 * clock-in concurrency. Time is deterministic via the fake clock
 * (Asia/Manila office; 2026-01-05 is a Monday).
 *
 * Login-throttle budget: exactly 5 logins in beforeAll (hr, mgrA, empA1,
 * empA2, empB1) — tokens are reused for the whole suite.
 * Tests share seeded state and run in declaration order by design.
 */
describe('Attendance (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let clock: FakeClock;
  let hr: TokenPairBody;
  let mgrA: TokenPairBody;
  let empA1: TokenPairBody;
  let empA2: TokenPairBody;
  let empB1: TokenPairBody;
  let regularTemplateId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (tokens: TokenPairBody) => ({
    Authorization: `Bearer ${tokens.accessToken}`,
  });

  /** Instant for a Manila-local wall time, e.g. manila('2026-01-05T09:00'). */
  const manila = (localIso: string): string =>
    DateTime.fromISO(localIso, { zone: 'Asia/Manila' }).toISO() as string;

  const setClock = (localIso: string) => clock.set(manila(localIso));

  async function db() {
    const { PrismaService } = await import('../src/database/prisma.service.js');
    return app.get(PrismaService).db;
  }

  function getDay(
    tokens: TokenPairBody,
    employeeId: string,
    workDate: string,
  ) {
    return http()
      .get(`/api/v1/attendance/days/${employeeId}/${workDate}`)
      .set(bearer(tokens));
  }

  beforeAll(async () => {
    clock = createFakeClock(manila('2026-01-05T08:00'));
    app = await createTestApp({ clock });
    people = await seedPeople(app);
    hr = await loginAs(app, people.users.hr.email);
    mgrA = await loginAs(app, people.users.mgrA.email);
    empA1 = await loginAs(app, people.users.empA1.email);
    empA2 = await loginAs(app, people.users.empA2.email);
    empB1 = await loginAs(app, people.users.empB1.email);

    const template = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(hr))
      .send({
        name: 'Regular (09:00-18:00)',
        startTime: '09:00',
        endTime: '18:00',
        crossesMidnight: false,
        graceMinutes: 10,
        breakMinutes: 60,
        workingDays: [1, 2, 3, 4, 5],
      })
      .expect(201);
    regularTemplateId = template.body.id as string;

    for (const user of [people.users.empA1, people.users.empA2]) {
      await http()
        .post('/api/v1/schedules/assignments')
        .set(bearer(hr))
        .send({
          employeeId: user.id,
          shiftTemplateId: regularTemplateId,
          effectiveFrom: '2026-01-01',
        })
        .expect(201);
    }
  }, 60_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('scenario: on-time clock-in, double-tap replay, open-session rejection, clock-out', async () => {
    setClock('2026-01-05T09:00');
    const first = await http()
      .post('/api/v1/attendance/clock-in')
      .set(bearer(empA1))
      .send({ idempotencyKey: 'a1-in-mon' })
      .expect(200);
    expect(first.body.punch.type).toBe('in');
    expect(first.body.day).toMatchObject({
      status: 'present',
      workedMinutes: 0,
      lateMinutes: 0,
      workDate: '2026-01-05',
    });

    // Scenario 3 (double tap): same key → identical punch, exactly one row.
    const replay = await http()
      .post('/api/v1/attendance/clock-in')
      .set(bearer(empA1))
      .send({ idempotencyKey: 'a1-in-mon' })
      .expect(200);
    expect(replay.body.punch.id).toBe(first.body.punch.id);
    const rows = await (await db()).orm.public.Punch.where({
      employeeId: people.users.empA1.id,
      idempotencyKey: 'a1-in-mon',
    }).all();
    expect(rows).toHaveLength(1);

    // Scenario 4 (open session): a second clock-in with a new key is rejected.
    setClock('2026-01-05T09:05');
    const second = await http()
      .post('/api/v1/attendance/clock-in')
      .set(bearer(empA1))
      .send({ idempotencyKey: 'a1-in-2' })
      .expect(409);
    expect(second.body.code).toBe('OPEN_SESSION_EXISTS');

    setClock('2026-01-05T18:00');
    const out = await http()
      .post('/api/v1/attendance/clock-out')
      .set(bearer(empA1))
      .send({ idempotencyKey: 'a1-out-mon' })
      .expect(200);
    expect(out.body.day).toMatchObject({ status: 'present', workedMinutes: 540 });

    const outAgain = await http()
      .post('/api/v1/attendance/clock-out')
      .set(bearer(empA1))
      .send({ idempotencyKey: 'a1-out-2' })
      .expect(409);
    expect(outAgain.body.code).toBe('NO_OPEN_SESSION');
  });

  it('scenario 2 (late): 09:11 arrival with 10-minute grace → late 11', async () => {
    setClock('2026-01-06T09:11');
    const inRes = await http()
      .post('/api/v1/attendance/clock-in')
      .set(bearer(empA2))
      .send({ idempotencyKey: 'a2-in-tue' })
      .expect(200);
    expect(inRes.body.day).toMatchObject({ status: 'late', lateMinutes: 11 });

    setClock('2026-01-06T18:00');
    const outRes = await http()
      .post('/api/v1/attendance/clock-out')
      .set(bearer(empA2))
      .send({ idempotencyKey: 'a2-out-tue' })
      .expect(200);
    expect(outRes.body.day).toMatchObject({
      status: 'late',
      lateMinutes: 11,
      workedMinutes: 529,
    });
  });

  it('rejects clock-in with no scheduled shift (422 NO_SCHEDULE_FOR_DATE)', async () => {
    setClock('2026-01-05T09:00'); // empB1 has no assignment yet
    const res = await http()
      .post('/api/v1/attendance/clock-in')
      .set(bearer(empB1))
      .send({ idempotencyKey: 'b1-in-nosched' })
      .expect(422);
    expect(res.body.code).toBe('NO_SCHEDULE_FOR_DATE');
  });

  it('scenario 7 (scope): manager sees reports only; others get 404', async () => {
    await getDay(mgrA, people.users.empA1.id, '2026-01-05').expect(200);

    const crossTeam = await getDay(mgrA, people.users.empB1.id, '2026-01-05').expect(404);
    expect(crossTeam.body.code).toBe('ATTENDANCE_DAY_NOT_FOUND');

    const colleague = await getDay(empA1, people.users.empA2.id, '2026-01-06').expect(404);
    expect(colleague.body.code).toBe('ATTENDANCE_DAY_NOT_FOUND');
  });

  it('scenario 1 (overnight): Mon 21:58 → Tue 06:03 is one Monday present day', async () => {
    const night = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(hr))
      .send({
        name: 'Night (22:00-06:00)',
        startTime: '22:00',
        endTime: '06:00',
        crossesMidnight: true,
        graceMinutes: 0,
        breakMinutes: 0,
        workingDays: [1, 2, 3, 4, 5],
      })
      .expect(201);
    await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empB1.id,
        shiftTemplateId: night.body.id,
        effectiveFrom: '2026-01-01',
      })
      .expect(201);

    setClock('2026-01-05T21:58');
    await http()
      .post('/api/v1/attendance/clock-in')
      .set(bearer(empB1))
      .send({ idempotencyKey: 'b1-in-mon-night' })
      .expect(200);

    setClock('2026-01-06T06:03');
    const out = await http()
      .post('/api/v1/attendance/clock-out')
      .set(bearer(empB1))
      .send({ idempotencyKey: 'b1-out-tue-night' })
      .expect(200);
    expect(out.body.day).toMatchObject({
      workDate: '2026-01-05',
      status: 'present',
      workedMinutes: 485,
    });
  });

  it('HR adjustment recomputes the day and writes an audit row; reason required; HR only', async () => {
    const adjusted = await http()
      .post('/api/v1/attendance/adjustments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA2.id,
        type: 'out',
        occurredAt: manila('2026-01-06T12:00'),
        workDate: '2026-01-06',
        reason: 'Forgot to clock out at lunch',
        idempotencyKey: 'adj-a2-1',
      })
      .expect(201);
    expect(adjusted.body.punch.source).toBe('adjustment');

    // The noon `out` now closes the session first: 09:11→12:00 = 169 worked.
    const day = await getDay(hr, people.users.empA2.id, '2026-01-06').expect(200);
    expect(day.body).toMatchObject({ status: 'late', workedMinutes: 169 });

    const audit = await (await db()).orm.public.AuditLog.where({
      entityId: adjusted.body.punch.id,
    }).all();
    expect(audit).toHaveLength(1);
    expect(audit[0]?.action).toBe('punch.adjusted');

    await http()
      .post('/api/v1/attendance/adjustments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA2.id,
        type: 'out',
        occurredAt: manila('2026-01-06T12:30'),
        workDate: '2026-01-06',
        reason: '   ',
        idempotencyKey: 'adj-a2-2',
      })
      .expect(400);

    const forbidden = await http()
      .post('/api/v1/attendance/adjustments')
      .set(bearer(empA1))
      .send({
        employeeId: people.users.empA1.id,
        type: 'in',
        occurredAt: manila('2026-01-06T09:00'),
        workDate: '2026-01-06',
        reason: 'self-service',
        idempotencyKey: 'adj-forbidden',
      })
      .expect(403);
    expect(forbidden.body.code).toBe('PERMISSION_DENIED');
  });

  it('nightly reconciliation marks absent/incomplete once due, idempotently', async () => {
    setClock('2026-01-07T09:00'); // Wed: empA1 clocks in and never out
    await http()
      .post('/api/v1/attendance/clock-in')
      .set(bearer(empA1))
      .send({ idempotencyKey: 'a1-in-wed' })
      .expect(200);

    setClock('2026-01-08T10:00'); // Thu morning: Wed cutoff (20:00) has passed
    const { AttendanceService } = await import(
      '../src/modules/attendance/attendance.service.js'
    );
    const attendance = app.get(AttendanceService);
    await attendance.reconcileDueDays(clock.now());

    const incomplete = await getDay(hr, people.users.empA1.id, '2026-01-07').expect(200);
    expect(incomplete.body.status).toBe('incomplete');
    const absent = await getDay(hr, people.users.empA2.id, '2026-01-07').expect(200);
    expect(absent.body.status).toBe('absent');

    // Idempotent: a second run changes nothing.
    await attendance.reconcileDueDays(clock.now());
    const again = await getDay(hr, people.users.empA1.id, '2026-01-07').expect(200);
    expect(again.body.status).toBe(incomplete.body.status);
    expect(again.body.workedMinutes).toBe(incomplete.body.workedMinutes);

    // Cleanup: close empA1's Wed session so later tests start clean.
    setClock('2026-01-07T19:00');
    await http()
      .post('/api/v1/attendance/clock-out')
      .set(bearer(empA1))
      .send({ idempotencyKey: 'a1-out-wed' })
      .expect(200);
  });

  it('locked-period seam: writes into a locked period get 409 DAY_LOCKED', async () => {
    await (await db()).orm.public.PayPeriod.create({
      startDate: '2026-01-09',
      endDate: '2026-01-09',
      status: 'locked',
      lockedAt: new Date(),
      lockedById: people.users.hr.id,
    });

    setClock('2026-01-09T09:00'); // Fri, inside the locked period
    const punch = await http()
      .post('/api/v1/attendance/clock-in')
      .set(bearer(empA1))
      .send({ idempotencyKey: 'a1-in-fri' })
      .expect(409);
    expect(punch.body.code).toBe('DAY_LOCKED');

    const adjust = await http()
      .post('/api/v1/attendance/adjustments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        type: 'in',
        occurredAt: manila('2026-01-09T09:00'),
        workDate: '2026-01-09',
        reason: 'locked period probe',
        idempotencyKey: 'adj-locked',
      })
      .expect(409);
    expect(adjust.body.code).toBe('DAY_LOCKED');
  });

  it('parallel clock-ins yield exactly one session; parallel same-key yields one punch', async () => {
    setClock('2026-01-12T09:00'); // Mon
    const attempt = (key: string) =>
      http()
        .post('/api/v1/attendance/clock-in')
        .set(bearer(empA1))
        .send({ idempotencyKey: key });
    const [r1, r2] = await Promise.all([attempt('cc-1'), attempt('cc-2')]);
    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.code).toBe('OPEN_SESSION_EXISTS');

    await http()
      .post('/api/v1/attendance/clock-out')
      .set(bearer(empA1))
      .send({ idempotencyKey: 'cc-out' })
      .expect(200);

    setClock('2026-01-13T09:00'); // Tue
    const sameKey = () =>
      http()
        .post('/api/v1/attendance/clock-in')
        .set(bearer(empA1))
        .send({ idempotencyKey: 'cc-same' });
    const [s1, s2] = await Promise.all([sameKey(), sameKey()]);
    expect(s1.status).toBe(200);
    expect(s2.status).toBe(200);
    expect(s1.body.punch.id).toBe(s2.body.punch.id);

    const rows = await (await db()).orm.public.Punch.where({
      employeeId: people.users.empA1.id,
      idempotencyKey: 'cc-same',
    }).all();
    expect(rows).toHaveLength(1);
  });
});
```


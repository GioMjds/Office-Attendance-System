# M5 Plan — Pay periods, export, audit endpoints

**Source:** `spec/SPEC-m5-payperiods.md` (V1, approved with 4 confirmed recommendations)
**Status:** Planning — dependency graph, task slices, verification checkpoints
**Next phase:** Tasks (Phase 3) → Implement (Phase 4)

---

## 1. Module boundary & dependency map

| Module id         | Responsibility                                                              | Depends on                                                                                                                                                                                                                                                                       |
| ----------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `periods`         | create/lock/unlock/export periods, summary, CSV, audit read                 | `attendance` (attendance days + recompute), `leave` (leave listener guards), `access` (ScopeService + permissions), `common/time` (ClockService), `database/prisma` (PayPeriod/AuditLog queries), `schedules` (resolveSchedule, isHoliday), `config` (ATTENDANCE_CUTOFF_MINUTES) |
| `attendance`      | punch service, recompute day, nightly reconcile, AttendanceDay locked state | `periods` (period status check guard), `schedules` (shift resolution), `leave` (leave events: punch.recorded, adjustment.recorded), `common/time` (ClockService, cutoffMinutes)                                                                                                  |
| `leave`           | request/decide/cancel, ledger, yearly grant, leave events                   | `attendance` (recomputeDay on leave.approved/cancelled), `periods` (period-locked guard), `database/prisma` (LeaveRequest/LeaveLedger), `common/time` (cutoff)                                                                                                                   |
| `access`          | Role/Permission map, ScopeService, @RequirePermission decorator             | — (foundation module)                                                                                                                                                                                                                                                            |
| `common/time`     | ClockService, workDate(), cutoffMinutes config                              | — (no module deps)                                                                                                                                                                                                                                                               |
| `database/prisma` | PayPeriod, AuditLog queries, transaction wrapper                            | — (shared service)                                                                                                                                                                                                                                                               |

**Build order:** `access` → `common/time` → `database/prisma` → `periods` → `attendance` + `leave` (in parallel per dependency order). The `periods` module must be compiled before `attendance` and `leave` can import the period-locked guard.

---

## 2. Major components (per module)

### `periods/`

| File                               | Purpose                                                                                                                                                           |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `periods.module.ts`                | Nest module, exports `PeriodsService`                                                                                                                             |
| `periods.controller.ts`            | HTTP handlers: POST /periods, GET /periods, POST /periods/:id/lock, POST /periods/:id/unlock, POST /periods/:id/export, GET /periods/:id/summary, GET /audit/logs |
| `periods.service.ts`               | Orchestration: create, lock, unlock, export, summary. Transactions, blocker collection, event emission, period status transitions.                                |
| `periods.domain/period-range.ts`   | `isCalendarMonth`, `rangesOverlap`, `enumerateDates`                                                                                                              |
| `periods/domain/period-summary.ts` | `buildPeriodSummary` — scheduled days, status buckets, leave days by type                                                                                         |
| `periods/domain/period-csv.ts`     | `renderPeriodCsv` via `csv-stringify` with `.toFixed(2)` formatting, LF, trailing newline                                                                         |
| `periods.service.spec.ts`          | Unit tests for lock blockers, summary, CSV, range validation                                                                                                      |
| `periods.e2e-spec.ts`              | Scenarios 10–12: lock with/without blockers, export fixture, audit filters, concurrency                                                                           |

### `attendance/`

| File                                 | Purpose                                                                                                                                              |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attendance.service.ts`              | recomputeDay, listDays, getDay, listPunches, visibleEmployeeIds. Adds `assertWorkDateUnlocked` guard (checks both `day.locked` AND `period.status`). |
| `punch.service.ts`                   | clockIn/clockOut/adjust — already has `assertNotLocked` that checks period status; add the period-status check from the same transaction.            |
| `leave-events.listener.ts`           | On `leave.approved`/`leave.cancelled`: skip days where `period.status !== 'open'` (i.e., reject or no-op).                                           |
| `attendance.domain/period-guards.ts` | Shared `isWorkDateInLockedPeriod(workDate)` and `assertWorkDateUnlocked(tx, employeeId, workDate)` used by punch, nightly, leave listener.           |
| `attendance.spec.ts`                 | Unit tests for recompute with locked/exported periods.                                                                                               |
| `attendance.e2e-spec.ts`             | Scenario 10: lock → adjustment rejected; Scenario 11: lock → leave approval blocked; concurrency: lock vs. punch.                                    |

### `leave/`

| File                    | Purpose                                                                                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `leave.service.ts`      | `decide`: add guard `if (period.status !== 'open') throw conflict('PERIOD_LOCKED', '...')` — rejects approvals/cancellations in locked/exported periods. |
| `leave.events.ts`       | Payloads for `leave.approved` / `leave.cancelled`.                                                                                                       |
| `leave.service.spec.ts` | Unit tests: decide blocks in locked period, guard is 3 lines.                                                                                            |

---

## 3. Implementation order (vertical slices)

Each slice is green (tests pass) before the next starts. All slices share the same test suite baseline (96 unit / 64 e2e green).

| Slice                               | Files touched                                                                                                                                                                                                                                                                                                                                                               | Key behavior                                                                                                                                                                                             | Verification                                                                     |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **S1: Reads + create** (~2h)        | `periods/domain/period-range.ts`, `periods.controller.ts`, `periods.service.ts` (create only), schemas, e2e scenario (create, list, get, overlap 409, non-month 422)                                                                                                                                                                                                        | POST /periods creates calendar-month period; overlap → 409; non-month → 422; payroll visibility: open periods hidden from GET /periods                                                                   | `bun run test` + `bun run test:e2e` green for slice                              |
| **S2: Lock + blockers** (~3h)       | `periods/domain/period-range.ts` (add open_session), `periods.service.ts` (lock), `periods/domain/period-csv.ts` (placeholder), `attendance/service.ts` (assertNotLocked already checks period status), `attendance/domain/period-guards.ts` (new shared guard), e2e scenario (lock with incomplete day + pending leave listed as blockers, lock without blockers succeeds) | Lock collects blockers (incomplete days + pending leave + open_session); throws 409 with `details.blockers`; lock emits `period.locked` event; `AttendanceDay.locked` set for range (idempotent handler) | e2e: lock with blockers listed; lock without blockers succeeds; audit row exists |
| **S3: Export + fixture** (~3h)      | `periods/domain/period-csv.ts` (full `.toFixed(2)` formatting, LF, trailing newline), `periods.controller.ts` (export handler), `periods.service.ts` (export: LOCKED→EXPORTED, audit `period.exported`), `test/fixtures/period-export.csv` (golden file), e2e scenario (lock → export → CSV byte-for-byte match; re-export identical; EXPORTED unchanged)                   | CSV matches fixture byte for byte; export from OPEN → 409; export from EXPORTED returns same rendering, no state change                                                                                  | e2e: fixture comparison; re-export idempotency; OPEN rejected                    |
| **S4: Unlock + immutability** (~2h) | `periods.service.ts` (unlock: LOCKED→OPEN, clear lockedAt/lockedById, audit `period.unlocked`), `attendance/domain/period-guards.ts` (unlock clears day.locked), `leave.service.ts` (PERIOD_LOCKED guard: reject decide/cancel in LOCKED/EXPORTED), e2e (unlock from LOCKED succeeds; from OPEN/EXPORTED → 409)                                                             | Unlock only from LOCKED; audit entry; day.locked cleared; HR can unlock; re-lock works                                                                                                                   | e2e: unlock states; leave guard blocks in locked period                          |
| **S5: Audit read** (~1h)            | `audit/service.ts` (listLogs with filters), `audit.controller.ts` (GET /audit/logs), e2e scenario (HR sees all; employee/manager/stranger see filtered/403)                                                                                                                                                                                                                 | Filters: actorId, entity, action, from, to; paginated; 403 for non-HR                                                                                                                                    | e2e: role-based audit read                                                       |
| **S6: Close-out** (~1h)             | Full `bun run test`, `bun run test:e2e`, `bun run build`, `bun run lint` all green; README section added for M5; milestone status updated                                                                                                                                                                                                                                   | Baseline 96 unit / 64 e2e stays green; no regressions                                                                                                                                                    | CI green                                                                         |

---

## 4. Risks & mitigations

| Risk                                                   | Mitigation                                                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Lock races with in-flight punch                        | Per-employee `FOR UPDATE` ordering (§2); concurrency test S2 fires lock + punch simultaneously                           |
| Lost `period.locked` event leaves `locked` flags stale | Period status is the source of truth for every write; listener is idempotent; guard paths don't depend on the flag alone |
| CSV fixture brittleness across Node versions           | Format `worked_hours` with `.toFixed(2)` before csv-stringify; one formatter, one fixture                                |
| Leave approval in locked period changes export         | 3-line guard in `leave.service.ts` → `decide`; test S4 verifies block; documented fallback if ever needed                |
| Summary permission confusion                           | Share `period:export` — one permission, one matrix row; audit matrix test references both endpoints                      |
| `open_session` blocker adds test complexity            | One concurrency test covers it; the check is in `periods.service.lock` only, not duplicated in punch                     |

---

## 5. Verification checkpoints (gate each slice)

- After S1: `bun run test` + `test:e2e` green for period create/list/get/overlap
- After S2: lock e2e scenario passes; punch/adjustment in locked period correctly rejected/allowed; audit row for lock
- After S3: CSV fixture `test/fixtures/period-export.csv` matches `res.text` byte for byte; re-export identical; OPEN rejected
- After S4: unlock e2e passes; leave approve/cancel in locked period → 409 `PERIOD_LOCKED`; day.locked cleared
- After S5: audit read e2e passes; HR sees all; employee sees 404 on open; manager sees team-filtered
- After S6: full suite green; `bun run build` no errors; lint clean; README updated

---

## 6. Task list (Phase 3 convention)

Tasks saved to `tasks/todo.md` (default from `planning-and-task-breakdown`). Each task is ~1 file, has explicit acceptance criteria, and a verify step. Task order follows the slice order above.

---

_Plan derived from approved spec `SPEC-m5-payperiods.md` V1. All four recommendations confirmed: open_session blocker, leave PERIOD_LOCKED guard, shared period:export permission, CSV .toFixed(2) formatting._

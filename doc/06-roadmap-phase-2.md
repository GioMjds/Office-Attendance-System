# OAS — Phase 2 Roadmap

## 1. Gate

Phase 2 starts **only after the MVP exit review passes (Friday, January 29, 2027)**. If the MVP slips, Phase 2 dates shift by the same amount; the order does not change.

Each phase is one week and ends with a tagged release (`v0.2.0`, `v0.3.0`, ...).

## 2. Timeline at a glance

| Phase       | Scope                               | Dates                   |
| ----------- | ----------------------------------- | ----------------------- |
| **P2.1** ✅ | Corrections (employee-initiated)    | Mon Feb 1 – Fri Feb 5   |
| **P2.2**    | Validations and edge-case hardening | Mon Feb 8 – Fri Feb 12  |
| **P2.3**    | Testing depth                       | Mon Feb 15 – Fri Feb 19 |
| **P2.4**    | Geofencing and location policy      | Mon Feb 22 – Fri Feb 26 |
| **P2.5**    | Notifications                       | Mon Mar 1 – Fri Mar 5   |
| **P2.6**    | Frontend thin slice                 | Mon Mar 8 – Fri Mar 19  |

## Current status (updated as of 2026-12-23)

- **P2.1 Corrections — done (T1–T8).** `corrections` module shipped: employee filing (14-day window, reason required, one pending per day, locked-period rejection), manager/HR approve–reject with decision-time eligibility re-derivation, approval inserts `source = correction` punches atomically and recomputes the day via the `correction.approved` event, requester/HR cancel, scope-filtered list/get, audit entries on decisions/cancels only. Permissions `correction:request/read/approve/cancel` granted (payroll: none).
- **Tests:** domain spec (22 cases) + corrections e2e (18 scenarios incl. races, locked periods, HR fallback, read scoping) + 5 authorization-matrix rows. Unit 118/118 and e2e 521/521 green; lint/build clean.
- **P2.2 §4.1 timebox (partial, by design) — done 2026-12-23.** Max session (16h) and future timestamps rejected on clock-out and HR adjustments (`SESSION_TOO_LONG`, `PUNCH_TIME_IN_FUTURE`, 422); other DTO bounds are listed as deferred under §4.1.
- **P2.5 Notifications (in-app) — done 2026-12-23.** `notifications` module: `Notification` model with unique `deliveryKey` (idempotent inserts), `notification:read` granted to every role, four self-scoped routes (`GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`; others' → 404), post-commit emits for leave/correction requested/rejected/cancelled and `attendance.incomplete` from the nightly job, `@OnEvent` listeners, authorization-matrix rows, and the web bell/badge (60s polling) + `/notifications` page.
- **Deferred:** email delivery and preferences, websocket/push, manager digest, period lock/unlock notifications.
- **Pending:** manual `v0.2.0` tag to close the phase.
- **Next:** finish P2.2 (edge-case catalogue) → P2.3.

The frontend can be pulled forward if you want something visual earlier; the API is already usable from Swagger.

---

## 3. P2.1 — Corrections (Feb 1 – Feb 5)

**Goal:** employees fix their own missed or wrong punches through an approved, audited request, replacing paper correction forms.

Scope:

- `corrections` module: `CorrectionRequest` (employee, work date, proposed in/out, reason, status, approver fields).
- Flow: employee files → manager (or HR fallback) approves/rejects → approval adds punches with `source = correction`; originals stay untouched; the day is recomputed.
- Same state machine and eligibility rules as leave (`PENDING → APPROVED | REJECTED | CANCELLED`).
- Rules: filing window (for example 14 days back), not allowed inside a locked period, one pending correction per work date, reason required, proposed times must make sense (in before out, within a plausible span).
- Audit entries on decisions; events `correction.approved` → attendance recompute.

Design notes:

- Do **not** build a generic approval engine yet. If overtime is added, extract the shared pattern from the two concrete implementations.
- Optional stretch: overtime requests using the same shape.

Tests: eligibility at decision time, locked-period rejection, duplicate pending request, approval produces correct recomputed status.

---

## 4. P2.2 — Validations and edge cases (Feb 8 – Feb 12)

**Goal:** turn "works on the happy path" into "behaves correctly on strange input and strange timing".

### 4.1 Validation hardening

- Maximum session length (for example 16 h) and minimum gap between punches (anti double-tap beyond idempotency).
- Reject punch timestamps from the future; server time is authoritative, client time is never trusted.
- Leave: maximum range length, no start in the distant past, reason length limits.
- Consistent error codes for every business-rule violation, documented in Swagger.
- Review every DTO for bounds, enums, and string lengths.

Deferred DTO follow-ups (audited 2026-12-23, not fixed in the §4.1 timebox):

- Adjustment `workDate` vs `occurredAt` consistency (derive from the timestamp or reject a mismatch).
- Leave request maximum range length and a bound on starts in the distant past.
- Leave type `annualAllowance` upper bound.
- Pay period maximum range length.
- Employee password-change path (separate task, not a bound).

### 4.2 Edge-case catalogue

Each row becomes a named test.

| #   | Occurrence                                                  | Expected behavior                                                                                         |
| --- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | DST transition inside a shift (in a DST timezone)           | Worked minutes reflect real elapsed time; work date unchanged                                             |
| 2   | Clock-in on a day with no schedule assignment               | Rejected or recorded as unscheduled work, per configured policy; no `AttendanceDay` unless policy says so |
| 3   | Shift template edited after days were computed              | History unchanged (shift snapshot); only future days use the new shift                                    |
| 4   | Schedule reassigned mid-day                                 | Day keeps its snapshot; new assignment applies from the next work date                                    |
| 5   | Holiday added after leave was approved                      | Leave days recounted; ledger adjusted with an explicit adjustment entry                                   |
| 6   | Leave spans two pay periods, one locked                     | Locked part immutable; cancellation of the locked part rejected, with a clear error                       |
| 7   | Manager deactivated with pending requests                   | Requests fall back to HR; audit entry written                                                             |
| 8   | Employee deactivated mid-leave                              | Future approved leave cancelled with reversing ledger entries                                             |
| 9   | Employee moves to an office in another timezone             | `work_date` uses the office in effect on that date                                                        |
| 10  | Approve and cancel race on one leave request                | Exactly one wins; ledger consistent                                                                       |
| 11  | Open session spanning midnight with no overnight shift      | Flagged `incomplete`; HR or correction resolves                                                           |
| 12  | Adjustment punch before an existing punch                   | Sessions re-paired chronologically; day recomputed                                                        |
| 13  | Clock-out arrives after the nightly job marked `incomplete` | Day recomputed to the correct status                                                                      |
| 14  | Event handler fails after a punch is stored                 | Reconciliation job repairs the day                                                                        |
| 15  | Clock skew between app server and database server           | Server uses one time source (database time for timestamps)                                                |

---

## 5. P2.3 — Testing depth (Feb 15 – Feb 19)

**Goal:** make confidence in the domain logic provable.

- **Testcontainers** for a disposable Postgres per test run (replacing the docker-compose test DB).
- **Property-based tests** with `fast-check` on the calculator: invariants such as "worked minutes never negative", "status deterministic for the same inputs", "recompute is idempotent", "adding an unrelated punch to another day never changes this day".
- **Mutation testing** (Stryker) on `domain/` and `common/time` to find tests that pass without really checking anything.
- **Test data builders** for employees, shifts, punches, leave, replacing ad hoc fixtures.
- **Coverage gates in CI**: domain ≥ 90%, overall reported but not obsessed over.
- **Load sanity check** with `autocannon` or `k6`: concurrent clock-ins from many employees and repeated same-employee spam; verify no duplicate sessions and the p95 target from the spec.
- **Flaky-test policy**: any flaky test is fixed or quarantined within the phase.

---

## 6. P2.4 — Geofencing (Feb 22 – Feb 26)

**Goal:** raise the cost of buddy punching and remote fake punches, honestly and with privacy in mind.

Scope:

- `OfficeGeofence`: office, latitude, longitude, radius in meters (multiple per office allowed).
- Punch request carries `lat`, `lng`, `accuracy_m` (optional by policy).
- Server computes distance (haversine) and stores on the punch: `location_status` (`inside`, `outside`, `unknown`), distance, accuracy. Raw coordinates stored only at punch time.
- Per-office **policy**: `off`, `warn` (record and flag), `enforce` (reject outside).
- Low-accuracy readings (accuracy larger than radius) are `unknown`, not `outside`.
- **Approved remote-work days** (a small request type or HR flag) bypass enforcement for that date.
- Alternative or complement: **IP allowlist** per office as a second signal.
- Reports: count of `outside`/`unknown` punches per employee for HR review.

Design notes and honesty:

- Client-supplied GPS can be spoofed. Geofencing raises friction and produces review signals; it is not proof. State this in the README.
- Privacy: collect the minimum, only at punch time, document retention, and make the policy visible to employees.
- Kiosk mode (a shared office device) is the stronger control and is a candidate for a later phase.

Tests: haversine unit tests at the radius boundary, policy matrix (`off`/`warn`/`enforce` × inside/outside/unknown), remote-day bypass, locked-period interaction.

---

## 7. P2.5 — Notifications (Mar 1 – Mar 5)

- `notifications` module driven by existing domain events (request created, decided, period lock reminders, missing clock-out).
- In-app notifications (table, unread count, mark read) first; email via `@nestjs/mailer` second, behind an interface so it can be disabled.
- Idempotent delivery keyed by event id; user preferences for email on/off.
- Daily digest for managers (pending approvals) as a scheduled job.

---

## 8. P2.6 — Frontend thin slice (Mar 8 – Mar 19)

Framework chosen at the end of M4. Generate a typed client from the OpenAPI document.

Screens, in priority order:

1. Login
2. Clock widget plus "my attendance" calendar (status per day)
3. Leave request form, balance, and request history
4. Manager approvals inbox and team attendance view
5. HR: employees, shifts, holidays, pay period lock and export

Principles: the UI never decides business rules, it renders what the API says; error codes map to friendly messages; role-aware navigation, with the server still the authority.

---

## 9. Later backlog (unscheduled)

- Half-day leave, leave carry-over, pro-rated accrual
- Manager delegation and full reporting-chain (recursive) scope
- Overtime requests and policies
- Kiosk mode and QR-code punching
- Deployment: production Docker image, hosted Postgres, environment promotion
- Observability: `nestjs-pino`, metrics, error tracking
- Multi-tenant support
- Mobile-friendly PWA

## 10. Phase 2 exit criteria

- Every edge case in section 4.2 has a passing, named test.
- The authorization matrix includes all new endpoints.
- README documents geofencing limits and privacy handling.
- CI includes coverage gates and the Testcontainers-based suite.

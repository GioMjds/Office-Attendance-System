# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users, from `doc/01-project-context.md` §5 and `doc/02-functional-specs.md` §2:

- **Employee** — clocks in/out from the web app, views own attendance, requests and cancels own leave.
- **Manager** — employee abilities, plus views team attendance and approves/rejects team leave. Sees and decides only for direct reports.
- **HR admin** — manages employees, offices, departments, shifts, holidays, and leave types; adjusts punches with a mandatory reason; locks pay periods and runs exports. There is no separate System Admin role in the MVP; it is merged into HR.
- **Payroll** — read-only access to locked periods and exports.

The API also has a minimally wired `super_admin` role (all permissions, `all` scope, seeded `admin@oas.local`; dynamic RBAC deferred) — see `doc/05-implementation-plan.md`, M4 status.

## Product Purpose

Office Attendance System (OAS) replaces paper logbooks, spreadsheet sign-in sheets, leave-by-chat/email, and hand-compiled monthly timesheets with one system of record for who worked when.

Confirmed goals, in priority order (`doc/01-project-context.md` §1, confirmed by the user 2026-12-19):

1. **Practice NestJS properly** — feature modules, guards, DTO validation, transactions, scheduled jobs, events, migrations, serious testing.
2. **Ship a portfolio piece that looks like real software** — a domain everyone understands, with hidden rules (shifts, approvals, scoped permissions, audit, period locking) that make the engineering visible.

What it does:

- Employees clock in/out; late, absent, incomplete, and worked-hours are calculated automatically against the assigned shift, including overnight shifts and holidays.
- Leave requests go through an approval state machine with a ledger-based balance that is always the sum of entries.
- Managers get scoped visibility: they see and decide only for their own team.
- HR can adjust a punch (audited, reason mandatory) so incomplete days always have a resolution path.
- Pay periods lock and export to CSV for payroll, with period locking so numbers cannot change afterward.
- Every sensitive change writes an audit entry in the same transaction.

MVP success means (`doc/01-project-context.md` §7): a seeded demo company runs a full month in an automated scenario test; the monthly CSV matches hand-computed values; the authorization test matrix passes; double-submitted clock-ins never duplicate; locked periods reject every write; calculator tests cover overnight, grace, holiday, approved leave, missing clock-out, and timezone boundaries.

## Positioning

The idea is common on purpose; the differentiator is **depth of correctness**, not novelty (`doc/01-project-context.md` §1).

Mechanisms a neighboring product could not truthfully copy without the same rules underneath:

- Derived truth, not stored edits: punches and ledger entries are append-only; `AttendanceDay` status and leave balances are recomputed from raw facts by an idempotent calculator (`doc/03-architecture.md` §2).
- Scope is separate from permission: "may you do this?" (permission) is enforced independently of "to whom?" (self / team / all), and out-of-scope reads hide existence (`doc/02-functional-specs.md` §2, `doc/03-architecture.md` §8).
- Approval eligibility is evaluated at decision time against the requester's current manager, never self-approval (`doc/02-functional-specs.md` BR-8/BR-9).
- Month-end close is provable: a period cannot lock while incomplete days or pending leave block it, and a locked period rejects all writes (`doc/02-functional-specs.md` §3.6).

## Operating Context

- **Single company**, one or more offices, **one timezone per office**; each employee has a single manager (single reporting line, direct reports only) (`doc/01-project-context.md` §8, `doc/03-architecture.md` D-6).
- Daily rhythm: employee punches in/out; managers watch team late/absent patterns instead of "I'll be late" chat messages; HR resolves incomplete days.
- Monthly rhythm: HR locks the pay period once blockers are cleared; payroll consumes the CSV export directly instead of a hand-built timesheet.
- Replacement mapping: logbook/sign-in sheet → punches and derived days; counting lates by hand → automatic `AttendanceDay` status; leave emails → `LeaveRequest`; balance spreadsheet → `LeaveLedger`; paper correction forms → audited HR punch adjustment (`doc/01-project-context.md` §6).
- Build context: solo developer, roughly 10–12 focused hours per week; development on Windows; PostgreSQL runs in Docker (`doc/01-project-context.md` §8).

## Capabilities and Constraints

**Implemented in the API (M0–M4, per `doc/05-implementation-plan.md` current status, 2026-12-19):**

- Auth: email/password login (Argon2), 15-minute access token, rotating 7-day refresh tokens stored hashed; reuse of a revoked refresh token revokes the token family; deactivated employees are rejected immediately.
- Employees, offices, departments: HR CRUD, deactivate-instead-of-delete (history preserved), manager assignment validation (not self, no cycles), scoped reads (self/team/all, out-of-scope reads return 404), audit rows for role/manager/status changes.
- Schedules: shift templates (start/end, crosses-midnight, grace minutes, working days), per-employee assignments with no-overlap rule, holidays per office.
- Attendance: idempotent punches with open-session rules, append-only punches, pure calculator + idempotent recompute, HR adjustment punches (audited), nightly reconciliation marking `absent`/`incomplete`, scoped reads.
- Leave: leave types, self-service full-day requests (holidays/non-working days excluded), manager/HR decision at decision time, cancel with ledger reversal, balance = ledger sum, yearly allowance grant (idempotent per employee/type/year).

**Planned MVP, not yet implemented (M5 — `doc/05-implementation-plan.md` §8):** pay periods with lock/unlock and blocker listing, locked-period write rejection, CSV export, and the audit read endpoint. Do not present these as shipped.

**Web app (`web/`):** scaffold only — TanStack Router + Vite + React 19 + Tailwind CSS 4 (`web/package.json`), a single welcome route (`web/src/routes/index.tsx`), no attendance UI yet. The framework decision is still recorded as open in the docs (`doc/04-libraries.md` §5, `doc/05-implementation-plan.md` M4 decision point) even though this scaffold exists; record the decision explicitly rather than assuming it.

**Constraints and terminology to preserve:**

- Timestamps stored in UTC; `work_date` computed in the office timezone; overnight shifts belong to the date they started (`doc/02-functional-specs.md` BR-1/BR-2).
- Day-status precedence: `holiday` > `on_leave` > `absent` > `incomplete` > `late` > `present` (BR-5).
- **Punch**: one immutable clock-in/out event. **AttendanceDay**: derived daily summary. **Ledger**: append-only leave entries; balance is their sum. **Pay period**: lockable date range, read-only once locked.
- API conventions: base path `/api/v1`, OpenAPI via `@nestjs/swagger`, consistent error body `{ statusCode, code, message, details? }`, `Idempotency-Key` required on punch endpoints (`doc/03-architecture.md` §9).
- Non-goals deferred to Phase 2+: employee-initiated corrections, overtime requests, geofencing/IP allowlists/biometrics, half-day leave and carry-over, manager delegation, email/push notifications, multi-tenancy, mobile app, kiosk mode (`doc/01-project-context.md` §4). Known MVP limitation: buddy punching is not prevented.

**Explicitly undecided:** an accessibility standard (none established in docs or code yet), and the recorded frontend framework decision noted above.

## Brand Commitments

- **Name:** Office Attendance System (OAS) — a working name; "rename freely" per `doc/01-project-context.md`.
- **Colors (binding, volunteered by the user 2026-12-19; recorded verbatim and expanded into the design system in root `DESIGN.md` — "The Bound Ledger", restrained plum ramp; implemented in `web/src/styles.css` by retinting the shadcn semantic tokens (dark mode from Plum Night)):** `#713B4B`, `#A65F70`, `#DDAEAD`, `#F7EEE5`.
- No other brand assets, logo, or voice guidelines are on hand in the repo.

## Evidence on Hand

- Product/engineering docs: `doc/01-project-context.md` through `doc/06-roadmap-phase-2.md`, plus ADRs under `doc/adr/`.
- API implementation with seeded demo data (`bun run seed` in `api/`) and OpenAPI docs generated from the NestJS app (`doc/03-architecture.md` §9).
- Test evidence at M4 close: 96 unit tests + 64 e2e tests passing, seed verified idempotent (`doc/05-implementation-plan.md` M4 status).
- Web scaffold at `web/` (see Capabilities) — placeholder content only, not product evidence.

Absences not to fabricate: no testimonials, pricing, production deployment claims, customer metrics, press, or brand assets exist in the repo.

## Product Principles

1. **Record raw facts immutably, derive everything else** — punches and ledger entries are append-only; attendance days and balances are computed, never hand-edited.
2. **Correctness is the differentiator** — pure, heavily tested domain rules (calculator, `workDate`, scope) over breadth of features.
3. **Separate permission from scope, and hide what is out of scope** — coarse permission first, then self/team/all resolution on every read and target-specific write.
4. **Idempotency by default for retryable writes** — punches, grants, and recompute must be safe to replay.
5. **Every sensitive change is auditable in the same transaction** — adjustments, decisions, role/manager/status changes, and period lock/unlock leave a provable trail.

## Accessibility & Inclusion

No accessibility standard or user-need requirement is established yet in `doc/` or `web/`; record one explicitly before UI work depends on it rather than assuming a target.

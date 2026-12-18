# Office Attendance System (OAS) — Project Context

> Working name: **OAS** (Office Attendance System). Category name in the industry: _Time & Attendance_ or _Workforce Time Management_. Rename freely.

## Document index

| File                        | Purpose                                                                         |
| --------------------------- | ------------------------------------------------------------------------------- |
| `01-project-context.md`     | Why this exists, problems solved, goals, roles, assumptions, risks              |
| `02-functional-specs.md`    | What the MVP must do: requirements, rules, data model, permissions              |
| `03-architecture.md`        | How it is built: architecture style, discipline, conventions, decisions         |
| `04-libraries.md`           | Libraries to use, why, and alternatives                                         |
| `05-implementation-plan.md` | Step-by-step NestJS plan with milestone target dates                            |
| `06-roadmap-phase-2.md`     | What follows the MVP: corrections, validations, testing, edge cases, geofencing |

---

## 1. Purpose

Two goals, in priority order:

1. **Practice NestJS properly**: feature modules, guards, DTO validation, transactions, scheduled jobs, events, migrations, and serious testing.
2. **Ship a portfolio piece** that looks like real software: a domain everyone understands, with enough hidden rules (shifts, approvals, scoped permissions, audit, period locking) that the engineering is visible.

The idea is common on purpose. The differentiator is **depth of correctness**, not novelty.

## 2. Problem statement

Small and mid-size offices often track attendance with a mix of paper, spreadsheets, and chat messages. The pain points:

| Manual practice                                  | Pain                                                                             | Who suffers           |
| ------------------------------------------------ | -------------------------------------------------------------------------------- | --------------------- |
| Paper logbook or Excel sign-in sheet             | Easy to forget, easy to fake, unreadable handwriting, no late/absent calculation | Employee, HR          |
| Leave requests by email or chat                  | Lost messages, no single approval record, no balance visibility                  | Employee, manager, HR |
| Leave balances in a spreadsheet                  | Out-of-date, formula mistakes, disputes                                          | HR, employee          |
| "I'll be late" chat messages                     | No record, no pattern visibility                                                 | Manager               |
| Monthly timesheet compiled by hand for payroll   | Slow, error-prone, last-minute corrections                                       | HR, payroll           |
| Paper correction forms ("I forgot to clock out") | No audit trail, silent edits                                                     | HR, auditors          |
| Verbal manager approvals                         | Cannot prove who approved what                                                   | Everyone              |

## 3. What OAS solves

- One **system of record** for who worked when, replacing the logbook and sheets.
- **Automatic** late, absent, incomplete, and worked-hours calculation against each employee's assigned shift.
- **Leave requests with approval** and a balance that is always correct.
- **Manager-scoped visibility**: managers see and decide only for their own team.
- A **monthly export** that payroll can use directly, with period locking so numbers cannot change afterward.
- An **audit trail** for every sensitive change.

## 4. Goals and non-goals (MVP)

**Goals**

- Employees clock in/out from the web app.
- Shift-aware daily attendance status, including overnight shifts and holidays.
- Leave request, approval, cancellation, and ledger-based balances.
- HR can adjust a punch (audited) so incomplete days always have a resolution path.
- Pay period locking and CSV export.
- Role- and scope-based authorization with an automated test matrix.

**Non-goals (deferred to Phase 2 or later)**

- Employee-initiated correction requests, overtime requests
- Geofencing, IP allowlists, biometrics, face recognition
- Half-day leave, leave carry-over, pro-rated accrual
- Manager delegation, multi-level reporting chain
- Email/push notifications
- Multi-tenant (multiple companies) support
- Mobile app, kiosk mode

## 5. Users and roles

| Role         | Responsibility                                                                             |
| ------------ | ------------------------------------------------------------------------------------------ |
| **Employee** | Clock in/out, view own attendance, request/cancel leave                                    |
| **Manager**  | Employee abilities, plus view team attendance and approve/reject team leave                |
| **HR admin** | Manage employees, shifts, holidays, leave types; adjust punches; lock periods; run exports |
| **Payroll**  | Read-only access to locked periods and exports                                             |

A separate System Admin role is merged into HR for the MVP.

## 6. Manual process → system mapping

| Manual process                      | OAS replacement                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------- |
| Logbook / sign-in sheet             | Clock in/out punches, derived daily records                                                 |
| Counting lates and absences by hand | Automatic `AttendanceDay` status                                                            |
| Leave emails and approvals          | `LeaveRequest` with approval state machine                                                  |
| Leave balance spreadsheet           | `LeaveLedger` (balance is the sum of entries)                                               |
| Manager "I'm late" messages         | Visible late status; team dashboard data                                                    |
| Manual monthly timesheet            | `PayPeriod` lock + CSV export                                                               |
| Paper corrections                   | HR punch adjustment with reason and audit entry (employee-initiated corrections in Phase 2) |

## 7. Success criteria for the MVP

The MVP is done when all of these are true:

1. A seeded demo company (HR, 2 managers, ~10 employees, 2 shifts including one overnight) runs through a full month in an automated scenario test.
2. The monthly CSV matches hand-computed expected values for that scenario.
3. The authorization test matrix (each role × each endpoint × self/report/stranger) passes.
4. Double-submitting a clock-in never creates two records.
5. A locked pay period rejects every write to its data.
6. The attendance calculator unit tests cover: overnight shift, grace period, holiday, approved leave, missing clock-out, and timezone boundaries.
7. The project can be started from a clean machine using only the README (Docker for Postgres, `npm run` scripts for migrate/seed/start).

## 8. Assumptions and constraints

- Single company; one or more offices; **one timezone per office**.
- Each employee has a **single manager** (single reporting line).
- Solo developer, roughly **10–12 focused hours per week**.
- Development on Windows; PostgreSQL runs in Docker.
- Frontend framework is **undecided**; the API is built first and documented with OpenAPI so any frontend can consume it.

## 9. Key risks

| Risk                                           | Impact                                | Mitigation                                                     |
| ---------------------------------------------- | ------------------------------------- | -------------------------------------------------------------- |
| Timezone and overnight-shift bugs              | Wrong late/absent results             | Pure `workDate()` function, heavy unit tests, UTC storage      |
| Buddy punching (a coworker clocks in for you)  | Data integrity                        | Documented limitation in MVP; geofence/IP/kiosk in Phase 2     |
| Scope creep                                    | MVP never finishes                    | Fixed cut list in the plan; Phase 2 is gated on MVP completion |
| Authorization leaks (manager sees other teams) | Data exposure                         | `ScopeService` on every read, e2e authz matrix                 |
| Concurrent or duplicate requests               | Duplicate punches, double-spent leave | Idempotency key, unique constraints, transactions              |
| Derived data drifting from raw data            | Wrong reports                         | Idempotent recompute function plus nightly reconciliation job  |

## 10. Glossary

- **Punch**: one immutable clock-in or clock-out event.
- **Session**: a clock-in paired with its following clock-out.
- **Work date**: the calendar date a shift belongs to, in the office's timezone. An overnight shift belongs to the date it started.
- **Shift template**: a named schedule (start, end, grace, working days).
- **Grace period**: minutes after shift start before an employee counts as late.
- **AttendanceDay**: the derived daily summary for one employee and one work date.
- **Ledger**: append-only list of leave balance changes; the balance is their sum.
- **Pay period**: a date range that can be locked, after which its data is read-only.

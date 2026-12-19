# OAS — Functional Specifications (MVP)

## 1. MVP scope

Modules: `auth`, `access`, `employees`, `offices`, `departments`, `schedules`, `attendance`, `leave`, `periods` (lock + export), `audit`.
Deferred: `corrections`, `notifications`, geofencing, overtime. See `06-roadmap-phase-2.md`.

The API surface (endpoints and request shapes) is designed at the start of each milestone, not up front.

---

## 2. Roles and permissions

Permissions are strings defined in code and mapped to roles. Scope (whose data) is resolved separately by `ScopeService`.

| Permission                      | Employee |   Manager   |       HR       |    Payroll     |
| ------------------------------- | :------: | :---------: | :------------: | :------------: |
| `attendance:punch`              |    ✅    |     ✅      |       ✅       |       —        |
| `attendance:read`               |   self   | team + self |      all       | locked periods |
| `attendance:adjust`             |    —     |      —      |       ✅       |       —        |
| `leave:request`                 |    ✅    |     ✅      |       ✅       |       —        |
| `leave:read`                    |   self   | team + self |      all       |       —        |
| `leave:approve`                 |    —     |    team     | all (fallback) |       —        |
| `leave:cancel`                  |   own    |     own     |      all       |       —        |
| `employees:read`                |   self   | team + self |      all       |  basic fields  |
| `employees:manage`              |    —     |      —      |       ✅       |       —        |
| `schedules:manage`              |    —     |      —      |       ✅       |       —        |
| `leave-policy:manage`           |    —     |      —      |       ✅       |       —        |
| `period:lock` / `period:unlock` |    —     |      —      |       ✅       |       —        |
| `period:export`                 |    —     |      —      |       ✅       |       ✅       |
| `audit:read`                    |    —     |      —      |       ✅       |       —        |

Scope kinds: `self`, `team` (direct reports), `all`.

---

## 3. Functional requirements

### 3.1 Auth (`auth`)

- **FR-AUTH-1** Login with email and password; returns an access token (15 min) in the body and a refresh token (7 days) in an httpOnly cookie (`Path=/api/v1/auth`, `SameSite=Lax`, `Secure` in production).
- **FR-AUTH-2** Refresh tokens rotate on use; the refresh token is stored hashed; logout invalidates it. Reuse of an already-revoked refresh token is treated as theft: all of the employee's refresh tokens are revoked.
- **FR-AUTH-3** Passwords are hashed with Argon2.
- **FR-AUTH-4** Login is rate limited.
- **FR-AUTH-5** Deactivated employees cannot log in. _(Implemented stricter in M2: the JWT strategy reloads the employee on every request and rejects inactive accounts immediately, so existing access tokens stop working at once — not only at the next refresh.)_

### 3.2 Employees (`employees`)

- **FR-EMP-1** HR creates, updates, and deactivates employees. Deactivation never deletes data.
- **FR-EMP-2** Each employee belongs to one office and one department and has at most one manager.
- **FR-EMP-3** HR can change role and manager; both are audited.
- **FR-EMP-4** An employee cannot be their own manager; manager cycles are rejected.
- **FR-EMP-5** HR manages offices (name, timezone) and departments.

### 3.3 Schedules (`schedules`)

- **FR-SCH-1** HR defines shift templates: start time, end time, crosses-midnight flag, grace minutes, working days.
- **FR-SCH-2** HR assigns a shift to an employee with `effective_from` and optional `effective_to`. Assignments for one employee cannot overlap.
- **FR-SCH-3** HR defines holidays per office.

### 3.4 Attendance (`attendance`)

- **FR-ATT-1** An employee can clock in and clock out. Each request carries an idempotency key; repeating a request with the same key returns the original result.
- **FR-ATT-2** Clock-in is rejected if the employee already has an open session. Clock-out is rejected if there is none.
- **FR-ATT-3** Punches are append-only. They are never updated or deleted.
- **FR-ATT-4** Each punch (re)computes the affected `AttendanceDay` through an idempotent calculator.
- **FR-ATT-5** A nightly job marks missed days as `absent` and unresolved open sessions as `incomplete`, after shift end plus a configurable cutoff.
- **FR-ATT-6** HR can add an adjustment punch with a mandatory reason. It is audited and recomputes the day.
- **FR-ATT-7** Employees read their own days; managers read team days; HR reads all.

### 3.5 Leave (`leave`)

- **FR-LV-1** HR defines leave types (name, paid, annual allowance).
- **FR-LV-2** An employee requests leave for a date range of full days. Days counted exclude non-working days and holidays.
- **FR-LV-3** A request is rejected if it overlaps another pending or approved request of the same employee, or if the balance is insufficient.
- **FR-LV-4** The employee's manager (or HR as fallback) approves or rejects, with an optional note. Self-approval is impossible.
- **FR-LV-5** Approval writes a negative ledger entry. Cancelling an approved request before its start date writes a reversing entry.
- **FR-LV-6** Approved leave marks covered days as `on_leave` through the attendance recompute.
- **FR-LV-7** A yearly job grants the annual allowance as ledger entries, idempotent per employee, type, and year.
- **FR-LV-8** Balance is always the sum of ledger entries.

### 3.6 Periods and export (`periods`)

- **FR-PER-1** HR creates monthly pay periods; periods cannot overlap.
- **FR-PER-2** Locking is rejected while the period has `incomplete` days or pending leave requests overlapping it; the rejection lists what blocks it.
- **FR-PER-3** A locked period rejects all writes to punches and attendance days within it. Unlocking is HR-only and audited.
- **FR-PER-4** Locked periods export to CSV: employee number, name, scheduled days, present, late, absent, leave days by type, worked hours.

### 3.7 Audit (`audit`)

- **FR-AUD-1** The following actions write an audit entry in the same transaction as the change: employee role/manager/status changes, punch adjustments, leave decisions, period lock/unlock, leave policy changes.
- **FR-AUD-2** Entries store actor, action, entity, entity id, before, after, and timestamp. They are read-only.

---

## 4. Business rules

| ID    | Rule                                                                                                                                                |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-1  | All timestamps are stored in UTC.                                                                                                                   |
| BR-2  | `work_date` is computed in the office timezone; an overnight shift belongs to the date it started.                                                  |
| BR-3  | Late = first clock-in later than shift start + grace.                                                                                               |
| BR-4  | Worked minutes = sum of closed sessions. Unpaid breaks are handled by punching out and in; shift break minutes are informational in the MVP.        |
| BR-5  | Day status precedence: `holiday` > `on_leave` > `absent` (no punches after cutoff) > `incomplete` (open session after cutoff) > `late` > `present`. |
| BR-6  | Only scheduled working days produce an `AttendanceDay`.                                                                                             |
| BR-7  | A shift snapshot is stored on the `AttendanceDay` so later schedule changes do not alter history.                                                   |
| BR-8  | Nobody decides their own request. A manager's request goes to their manager, or HR if none.                                                         |
| BR-9  | Approval eligibility is checked at decision time, not request time.                                                                                 |
| BR-10 | Locked periods are immutable.                                                                                                                       |
| BR-11 | Every HR adjustment requires a reason.                                                                                                              |
| BR-12 | Deactivated employees keep all history.                                                                                                             |

---

## 5. State machines

**LeaveRequest**

```
PENDING ──approve──▶ APPROVED ──cancel (before start)──▶ CANCELLED
   │
   ├──reject──▶ REJECTED
   └──cancel──▶ CANCELLED
```

**PayPeriod**

```
OPEN ──lock──▶ LOCKED ──export──▶ EXPORTED
  ▲              │
  └───unlock─────┘   (HR only, audited)
```

**AttendanceDay status** is derived, never set directly (except `locked`).

---

## 6. Data model

| Entity                 | Key fields                                                                                               | Constraints                                      |
| ---------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| **Office**             | name, timezone                                                                                           |                                                  |
| **Department**         | name, office_id                                                                                          |                                                  |
| **Employee**           | email, password_hash, employee_no, office_id, department_id, manager_id, role, hire_date, status         | unique email, unique employee_no, manager ≠ self |
| **RefreshToken**       | employee_id, token_hash, expires_at, revoked_at                                                          |                                                  |
| **ShiftTemplate**      | name, start_time, end_time, crosses_midnight, grace_minutes, working_days[]                              |                                                  |
| **ScheduleAssignment** | employee_id, shift_template_id, effective_from, effective_to                                             | no overlapping ranges per employee               |
| **Holiday**            | office_id, date, name                                                                                    | unique (office, date)                            |
| **Punch**              | employee_id, type (IN/OUT), timestamp_utc, source, idempotency_key                                       | append-only; unique (employee, idempotency_key)  |
| **AttendanceDay**      | employee_id, work_date, shift_snapshot, first_in, last_out, worked_minutes, late_minutes, status, locked | unique (employee, work_date)                     |
| **LeaveType**          | name, paid, annual_allowance                                                                             |                                                  |
| **LeaveRequest**       | employee_id, type_id, start_date, end_date, days, reason, status, approver_id, decided_at, decision_note |                                                  |
| **LeaveLedger**        | employee_id, type_id, delta_days, reason (accrual/request/adjustment), request_id                        | append-only                                      |
| **PayPeriod**          | start_date, end_date, status                                                                             | no overlap                                       |
| **AuditLog**           | actor_id, action, entity, entity_id, before, after, at                                                   | append-only                                      |

---

## 7. Non-functional requirements

- **Correctness first**: domain calculators have ≥ 90% unit test coverage.
- **Performance**: clock-in under 200 ms at p95 for a single office of ~200 employees on a dev machine; list endpoints paginated.
- **Security**: Argon2 hashing, helmet, rate-limited login, whitelisted DTOs (`forbidNonWhitelisted`), no entity leaks in responses, secrets from environment only.
- **Reliability**: all multi-write operations are transactional; recompute is idempotent and can be re-run safely.
- **Observability**: structured logs with a request id; a health endpoint.
- **Reproducibility**: migrations and seeds run from scratch with one command each.

---

## 8. Key acceptance scenarios

1. **Overnight shift**: employee on a 22:00–06:00 shift clocks in at 21:58 on Monday and out at 06:03 on Tuesday. One `AttendanceDay` exists for Monday, status `present`, worked ≈ 8h05m.
2. **Late**: shift starts 09:00 with 10 min grace; clock-in at 09:11 gives status `late`, `late_minutes = 11`.
3. **Double tap**: two clock-in requests with the same idempotency key produce one punch and identical responses.
4. **Open session**: clock-in twice with different keys → second is rejected.
5. **Leave across a holiday**: Mon–Fri request containing a Wednesday holiday counts 4 days.
6. **Overlap**: a second request overlapping an approved one is rejected.
7. **Scope**: a manager requesting a non-report's attendance gets 403/404, not data.
8. **Self-approval**: a manager approving their own leave is rejected.
9. **Transfer**: a manager transferred away loses the ability to decide pending requests of the former report; the new manager gains it.
10. **Period lock**: after locking, an HR adjustment inside the period is rejected; after unlock it succeeds and is audited.
11. **Lock blockers**: locking with an `incomplete` day returns the blocking items.
12. **Export**: the CSV for the seeded month matches the expected fixture exactly.

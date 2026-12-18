# Intent — M3: Schedules and attendance

Confirmed 2026-12-18 via interview-me (explicit "Yes, confirmed").

- **Outcome:** Ship `05-implementation-plan.md` §6 (M3) in full — schedules
  (shift templates, assignments, holidays), calculator-first, advisory-locked
  idempotent punching on server time, HR adjustment, nightly absent/incomplete,
  scoped reads.
- **User:** Seeded employee/HR via the API; M4 (leave) and M5 (periods) build on
  the recompute + lock-check seams this creates.
- **Why now:** M0–M2 are done; punching correctness is the "never cut" gate
  everything downstream (leave recompute, period immutability) assumes.
- **Success:** Seeded employee clocks in/out via API with correct day status;
  scenarios 1–4 + 7 pass (overnight = one Monday `present` day ≈8h05m,
  late-by-1-past-grace, double-tap idempotency, open-session rejection, manager
  scope 404); parallel clock-ins yield exactly one session.
- **Constraint:** Quality gates beat the Jan 7–14 box. Server-time only;
  unscheduled clock-in rejected `422`; cutoff is global config; leave flag and
  locked check are seams in M3 (no leave workflow, no period locking yet).
- **Out of scope:** Web UI (framework decision lands end of M4), leave
  lifecycle, period lock/unlock/export, audit read endpoint,
  corrections/notifications/overtime.

## Decisions locked during the interview

1. **Scope:** full §6, even if it overruns the Jan 7–14 / ~14h box. Quality
   gates (calculator tests, idempotent locked punching) are never cut.
2. **Punch timestamp:** server `ClockService.now()` only for employee
   clock-in/out — no client-supplied `occurredAt`. Explicit time exists only on
   the HR adjustment path (mandatory reason, audited). Tests control time by
   overriding the clock provider.
3. **Unscheduled punches:** clock-in rejected `422` when no assignment covers
   the date or the weekday is not a working day. A holiday on a working weekday
   is still scheduled — punch accepted, status resolves to `holiday`.
   Clock-out against an open session always proceeds on the session's work
   date.

## Downstream

Detailed implementation plan: `doc/m3-schedules-attendance-plan.md`.

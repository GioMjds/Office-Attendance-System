# ADR-007: D-5 — @nestjs/schedule for jobs

Status: accepted (M1, used from M3)

## Context

Two recurring jobs exist: nightly attendance reconciliation (mark
absent/incomplete days whose shift window has passed) and the yearly
leave-allowance grant (daily-midnight cron plus an HR-triggered
endpoint). Both must be idempotent and safe if a tick overlaps the
previous run.

## Decision

`@nestjs/schedule` (`@Cron` providers) registered once in
`app.module.ts`. Cron classes only trigger and log; logic lives in
the owning service (`AttendanceService.reconcileDueDays(now)`,
`YearlyGrantService`). Each job guards against overlapping runs, and
idempotency is structural: reconciliation recomputes from punches
(unchanged input → unchanged day), and grants are unique per
(employee, type, year) in the contract.

## Alternatives considered

- **BullMQ / distributed queue:** needed with worker processes and
  retried job delivery; unjustified for two idempotent in-process
  jobs on one instance.
- **External cron hitting an admin endpoint:** works, but splits
  scheduling truth between infrastructure and code.

## Consequences

- Job timing follows the single app instance's clock
  (`ClockService`); tests drive `reconcileDueDays` directly with a
  fake clock.
- Revisit trigger: multi-instance deployment (then jobs need leader
  election or a queue — see ADR-005's revisit condition).

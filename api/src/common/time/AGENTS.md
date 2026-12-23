# AGENTS.md

Scope: api/src/common/time/ - pure workDate() + injectable ClockService. All date math goes here; no ad-hoc new Date() arithmetic in domain code.

## In this codebase

- workDate() returns the working date (business-day logic) for the current context � used by leave calculations, shift windows, payroll.
- ClockService is an injectable Clock (wraps Date) so time logic can be mocked in tests. Domain code depends on ClockService, not new Date().

## Rules

- All date arithmetic (adding/subtracting days, checking weekdays) lives in common/time/. Domain code that needs a date calls clockService.workDate() or similar never new Date() directly.
- ClockService is @Injectable() with default singleton scope. Provide a test double that returns fixed dates when writing unit tests.
- Never add new Date() arithmetic in src/modules/ � it will be flagged in code review as a cross-module boundary violation.

## Gotchas

- workDate() depends on ClockService.now(). In production it uses the real Date; in tests, swap the provider to control the current date.
- Timezone handling: workDate() assumes the app configured timezone. Do not mix utc() or local() without a concurrent task to adjust the function signature.

## Reference

- Global NestJS rules: ../../AGENTS.md.

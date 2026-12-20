# ADR-004: D-2 — Luxon for timezones

Status: accepted (M1)

## Context

Almost every domain rule is timezone-shaped: an office has one
timezone, a shift belongs to a *work date* in that timezone, overnight
shifts cross midnight, and late/absent derivation depends on local
wall-clock boundaries. The timezone math is concentrated in
`api/src/common/time/` — `workDate(timestampUtc, officeTz, shift)`,
`shiftWindow(...)`, and the injectable `ClockService`.

## Decision

Use Luxon (`DateTime` with explicit zones) for all timezone-aware
arithmetic. Timestamps are stored in UTC; `workDate` resolves the
office-local date a punch belongs to (an overnight shift's date is the
date the shift *started*). Domain code never does ad-hoc `Date`
arithmetic — tests even exercise a DST zone the office itself does not
have, so spring-forward/fall-back behavior is pinned.

## Alternatives considered

- **date-fns-tz:** capable, but the zone API is clunkier for the
  repeated `fromJSDate(now, { zone })` → ISO-date conversions this
  codebase performs.
- **Temporal API:** the right long-term model, but not yet safely
  usable in the Bun/Node runtime targeted here.

## Consequences

- Overnight, midnight-boundary, and DST cases are unit-testable pure
  functions (`work-date.spec.ts`, calculator specs) without a database.
- One remembered rule for future code: wall-clock inputs like
  `startTime` are office-local; instants are always UTC.

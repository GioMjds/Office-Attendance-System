# ADR-005: D-3 — In-process events

Status: accepted (M1, used from M3)

## Context

Several writes have cross-module side effects: a punch must recompute
its attendance day, approved leave must refresh affected days, and
locking a period must flag its days locked. These effects must not
fail the committed write, and recomputation must be idempotent.

## Decision

One process, Nest's `EventEmitterModule`: services commit their
transaction first, then `emitAsync` a typed domain event
(`punch.recorded`, `adjustment.recorded`, `leave.approved`,
`leave.cancelled`, `period.locked`, `period.unlocked`). Listeners
live in the consuming module and are idempotent; emitter failures are
swallowed and logged. The nightly reconciliation job is the repair
path — any missed recompute is rebuilt from punches + snapshot on the
next run.

## Alternatives considered

- **Message queue / outbox table:** correct at multi-instance scale,
  but operational weight (broker, consumers, poison messages) this
  single-office, single-process system does not need yet.
- **Direct cross-module service calls:** couples features, breaks the
  module boundary (ADR-001), and tempts callers to skip the
  commit-then-emit ordering.

## Consequences

- Event handlers must stay idempotent and order-tolerant; the manual
  lock-vs-punch serialization gap noted at M5 close is accepted
  because the `period.locked` listener reduces to a flag flip.
- Revisit trigger: running more than one API instance, or needing
  delivery guarantees beyond same-process retry-by-reconciliation.

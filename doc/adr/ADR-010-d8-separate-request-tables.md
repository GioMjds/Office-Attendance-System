# ADR-010: D-8 — Separate request tables per type

Status: accepted (M1, embodied by leave in M4)

## Context

Leave requests have a state machine (`PENDING → APPROVED | REJECTED
| CANCELLED`), decision-time eligibility, ledger side effects, and
attendance recompute events. Corrections (Phase 2.1) and possibly
overtime will look similar. A generic approval engine promises to
share that machinery — at the cost of generic tables, stringly-typed
payloads, and constraints that fight the type system.

## Decision

One table (and one service) per request type. `LeaveRequest` carries
its own columns and invariants in the Prisma contract; the shared
*pattern* (state machine, decision-time eligibility, audit rows,
post-commit events) is copied deliberately, not abstracted.

## Alternatives considered

- **Generic approval engine** (`requests` + `request_events` +
  per-type payload JSON): rejected for now. Two concrete
  implementations are the minimum evidence for the right abstraction;
  speculating earlier historically produces the wrong one.
- **One table with a `type` discriminator:** mixes columns and
  invariants across types that diverge immediately (balances vs
  proposed punches).

## Consequences

- Leave's invariants (balance re-check inside the approval
  transaction, reversal entries on cancel) live in its service, not
  in framework code.
- Phase 2.1 corrections get their own `CorrectionRequest` following
  the same pattern; if overtime follows, extract the shared pattern
  from the two (or three) concrete implementations then.

# ADR-008: D-6 — Single reporting line, direct reports only

Status: accepted (M1)

## Context

Manager-scoped visibility is a core promise ("managers see and decide
only for their own team"), but multi-level hierarchy support
(recursive teams, delegation, matrix reporting) is a large surface
the MVP does not need.

## Decision

Each employee has at most one `managerId`. Assignment validates
not-self and rejects manager cycles (422 `SELF_MANAGER` /
`MANAGER_CYCLE`). `ScopeService` kind `team` resolves to the actor
plus **direct reports only** — no recursion. Leave-decision
eligibility is evaluated against the requester's *current* manager
at decision time (or HR/super_admin), never the requester.

## Alternatives considered

- **Full reporting chain (recursive scope):** deferred; the
  `managerId` column and cycle checks already keep the graph a
  forest, so recursive resolution can be added behind `ScopeService`
  later without data migration.
- **Many-to-many manager assignments / delegation:** backlog item
  (Phase 2+), with the same seam.

## Consequences

- Manager transfers are simple and auditable; a pending request
  simply follows the new manager (scenario 9, M4).
- Deactivated-manager fallbacks and multi-level scope, if ever
  needed, arrive as edge cases in the Phase 2 catalogue (rows 7–8)
  rather than a redesign.

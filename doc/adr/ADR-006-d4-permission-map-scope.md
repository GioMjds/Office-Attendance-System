# ADR-006: D-4 — Hand-rolled permission map + ScopeService

Status: accepted (M1)

## Context

Authorization has two different questions: *what* may an actor do
(permission) and *to whom* (scope: self, direct-report team, or
everyone). Five fixed roles (employee, manager, hr, payroll,
super_admin) and fifteen permissions cover the MVP; scope varies per
endpoint and per record.

## Decision

- `ROLE_PERMISSIONS` in `api/src/common/types/permissions.ts`: a
  static role → permission-set map. `hr` and `super_admin` currently
  hold every permission; `super_admin` is differentiated only by
  who may grant/revoke the role itself.
- `@RequirePermission(...)` + the global `PermissionsGuard`, which
  fails closed: any non-public route without the decorator is denied.
- `ScopeService.forActor(actor)` returns a `{ kind, actorId }`
  descriptor with no database dependency; repositories apply it.
  Out-of-scope single reads answer `404` (existence hidden); scoped
  lists answer filtered `200`s. Payroll's locked-periods-only rule
  is layered in the periods read paths, not a fourth scope kind.
- The M6 authorization-matrix suite pins every route × role ×
  relation cell against this map.

## Alternatives considered

- **CASL:** powerful attribute-based rules, but five roles with simple
  rules do not repay the DSL; revisit if rules become
  attribute-heavy (e.g. dynamic RBAC).
- **Per-endpoint hand checks:** duplicated logic, easy to forget a
  scope filter — exactly what the guard + matrix exist to prevent.

## Consequences

- Adding a role or permission is a deliberate, reviewed change to one
  map plus matrix rows.
- Dynamic RBAC (custom roles, per-role permission sets,
  last-super-admin protection) is deferred to a future module; the
  map is the seam it will replace.

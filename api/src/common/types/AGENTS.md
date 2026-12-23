# AGENTS.md

Scope: api/src/common/types/ - Role/Permission map and AuthenticatedActor (the one shared actor shape).

## In this codebase

- permissions.ts defines the Role enum (ADMIN, MANAGER, EMPLOYEE) and the Permission type (canManageUsers, canApproveLeave, etc.).
- AuthenticatedActor is the JWT-strategy-populated shape returned by @CurrentActor() decorator; thrown 401 when absent.

## Rules

- Import AuthenticatedActor from here when you need the JWT-populated actor shape. Do not define a new actor type in a feature module � stay with the shared one to avoid circular deps.
- Permission checks belong in PermissionsGuard (@RequirePermission()) or service-level hasAllPermissions() � never inline @UseGuards logic in controllers.
- The Role enum and Permission type are stable. Adding new ones requires a task and a consensus discussion � they are not dd-at-will constants.

## Gotchas

- AuthenticatedActor is NOT the same as request.user from Passport. The decorator populates it from the JWT strategy; if no JWT is present, it throws 401. Do not read request.user expecting an AuthenticatedActor.
- Feature modules may import permissions.ts types, but may not import from modules/ or integrations/ � this is the strict boundary.

## Reference

- Global NestJS rules: ../../AGENTS.md.

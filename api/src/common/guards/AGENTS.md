# AGENTS.md

Scope: `api/src/common/guards/` - authentication/authorization guards.

## In this codebase

- `JwtAuthGuard` (`jwt-auth.guard.ts`) extends `AuthGuard('jwt')` from
  `@nestjs/passport`, injects `Reflector`, and in `canActivate` returns
  `true` immediately when `@Public()` metadata resolves
  (`getAllAndOverride(IS_PUBLIC_KEY, [handler, class])`); otherwise it calls
  `super.canActivate(context)`.
- `PermissionsGuard` (`permissions.guard.ts`) is the authorization guard:
  registered globally (`APP_GUARD` in `app.module.ts`), it skips `@Public()`
  routes, fails closed with `PERMISSION_NOT_DECLARED` (403) when a route
  declares no `@RequirePermission()`, 401s when `request.user` is absent,
  and otherwise requires **all** declared permissions (AND semantics) via
  `hasAllPermissions()` in `../types/permissions.ts`. Denials throw
  `DomainException` (`PERMISSION_DENIED`).
- `JwtAuthGuard` is **not wired**: no `APP_GUARD` registration and no
  Passport JWT strategy exists yet (the strategy + registration land
  together in M2). `@nestjs/passport` / `passport-jwt` are installed but
  unused beyond the guard class. Active global guards today are
  `ThrottlerGuard` and `PermissionsGuard`.

## Rules

- Guards decide allow/deny only: return boolean (or the `super.canActivate`
  result) or throw `DomainException` with a stable `code` (mapped to the
  standard error body by `AllExceptionsFilter`). Never shape
  responses, never transform data, never do validation (pipes) or business
  logic (services), never query Prisma for business state.
- Never instantiate a guard with `new`. Let Nest construct it (listed as a
  provider, referenced by class in `@UseGuards(...)`, or registered via
  `APP_GUARD`) so DI - here `Reflector` injection - works.
- Metadata from decorators (`../decorators/AGENTS.md`): handler beats class
  via `getAllAndOverride`.
- New guard = new cross-module concern only. Feature-specific checks belong
  in the module.

## Gotchas

- Registering `JwtAuthGuard` today breaks the app: with no `'jwt'` Passport
  strategy registered, every non-public route fails authentication. Wire it
  only in the same change that adds the strategy/module - never as a
  preparatory step.
- Adding a guard file wires nothing: register globally (`APP_GUARD`) or apply
  with `@UseGuards`.
- `@Public()` affects `JwtAuthGuard` (once wired in M2) and
  `PermissionsGuard`; it does not disable throttling
  (`@Throttle`/`@SkipThrottle` from `@nestjs/throttler` control that, and the
  global `ThrottlerGuard` runs regardless).

## Reference

- Parent: `../AGENTS.md`. Global NestJS rules: `../../../AGENTS.md`.

# AGENTS.md

Scope: `api/src/common/guards/` - authentication/authorization guards.

## In this codebase

- `JwtAuthGuard` (`jwt-auth.guard.ts`) is the only guard here. It extends
  `AuthGuard('jwt')` from `@nestjs/passport`, injects `Reflector`, and in
  `canActivate` returns `true` immediately when `@Public()` metadata resolves
  (`getAllAndOverride(IS_PUBLIC_KEY, [handler, class])`); otherwise it calls
  `super.canActivate(context)`.
- It is **not wired**: no `APP_GUARD` registration, no `@UseGuards(...)`
  anywhere, and no Passport JWT strategy (`JwtStrategy`, `PassportModule`)
  exists in the codebase. `@nestjs/passport` / `passport-jwt` are installed
  but unused beyond this class. Today the only active guard is
  `ThrottlerGuard` (global, in `app.module.ts`).

## Rules

- Guards decide allow/deny only: return boolean (or the `super.canActivate`
  result) or throw `UnauthorizedException`/`ForbiddenException`. Never shape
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
- `@Public()` only affects `JwtAuthGuard`; it does not disable throttling
  (`@Throttle`/`@SkipThrottle` from `@nestjs/throttler` control that, and the
  global `ThrottlerGuard` runs regardless).

## Reference

- Parent: `../AGENTS.md`. Global NestJS rules: `../../../AGENTS.md`.

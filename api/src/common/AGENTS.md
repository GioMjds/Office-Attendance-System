# AGENTS.md

Scope: `api/src/common/` - reusable, cross-cutting Nest primitives shared by all modules.

## Layout

- `decorators/` - `Public()` (`IS_PUBLIC_KEY`, metadata), `ClientIp()` and
  `UserAgent()` (param decorators), `RequirePermission()` (metadata) and
  `CurrentActor()` (returns `request.user`). See `decorators/AGENTS.md`.
- `guards/` - `JwtAuthGuard` (extends Passport `AuthGuard('jwt')`, honors
  `@Public()`; **not registered** until the M2 JWT strategy lands) and
  `PermissionsGuard` (global `APP_GUARD`; fails closed without
  `@RequirePermission()`). See `guards/AGENTS.md`.
- `middleware/` - `LoggerMiddleware`: one HTTP line per request plus an
  `x-request-id` header. See `middleware/AGENTS.md`.
- `pipes/` - `ZodValidationPipe` for per-route Zod schemas; currently used
  nowhere and buggy. See `pipes/AGENTS.md`.
- `utils/` - `firstHeaderValue()` only, used by the two header param
  decorators. See `utils/AGENTS.md`.
- `errors/` - `DomainException` (stable business `code` + HTTP status).
- `filters/` - `AllExceptionsFilter`, the global `APP_FILTER` mapping every
  error to `{ statusCode, code, message, details? }`.
- `time/` - pure `workDate()` + injectable `ClockService`. All date math
  goes here; no ad-hoc `new Date()` arithmetic in domain code.
- `pagination/` - `resolvePagination()`/`paginatedResult()` (capped limit)
  and the `paginationQuerySchema` edge schema.
- `types/` - `Role`/`Permission` map and `AuthenticatedActor` (the one
  shared actor shape; feature modules may import it from here).

## Rules

- Keep it feature-agnostic: no business rules, no Prisma queries.
- Never import from `modules/` or `integrations/` here - runtime or type-only.
  There is no shared auth/user type to import, and inventing one to justify a
  reverse import is forbidden; shapes owned by a feature stay with that
  feature (see `types/AGENTS.md`).
- This folder is **not a `@Module`**: classes are picked up only when a owning
  module lists them as providers, references them in `@UseGuards` /
  `@UseInterceptors` / `@UseFilters`, registers an `APP_*` token, or applies
  them in `configure()`. Defining a class here wires nothing.
- Import by full path with the `.js` suffix, e.g.
  `../pipes/zod-validation.pipe.js`; no barrel (`index.ts`) files.
- One primitive per file; name the file after the export.
- `ExecutionContext` / `switchToHttp()` belong only in guards, decorators,
  interceptors and filters in this folder. Nothing here may read validated
  input except pipes, or `request.user` except `@CurrentActor()` (which
  returns the JWT strategy's populated actor and throws 401 when absent)
  and `PermissionsGuard`.

## Gotchas

- The throttling guard is not here: `ThrottlerGuard` is the global
  `APP_GUARD` in `app.module.ts`, tuned per-route with `@Throttle` /
  `@SkipThrottle` from `@nestjs/throttler`.
- `ZodValidationPipe` currently returns `safeParse`'s result object instead
  of parsed data; `main.ts` uses the global `StandardSchemaValidationPipe`.
- `interceptors/` is still an empty placeholder; add code there only when
  a second module needs the same interceptor.

## Reference

- Global NestJS rules: `../../AGENTS.md`.

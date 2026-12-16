# AGENTS.md

Scope: `api/src/common/` - reusable, cross-cutting Nest primitives shared by all modules.

## Layout

- `decorators/` - `Public()` (`IS_PUBLIC_KEY`, metadata), `ClientIp()` and
  `UserAgent()` (param decorators). See `decorators/AGENTS.md`.
- `guards/` - `JwtAuthGuard` only: extends Passport `AuthGuard('jwt')`,
  honors `@Public()`, and is registered globally in `app.module.ts` (the
  strategy lives in `modules/admin/auth/jwt.strategy.ts`). See `guards/AGENTS.md`.
- `middleware/` - `LoggerMiddleware`: one HTTP line per request plus an
  `x-request-id` header. See `middleware/AGENTS.md`.
- `pipes/` - `ZodValidationPipe` for per-route Zod schemas; currently used
  nowhere and buggy. See `pipes/AGENTS.md`.
- `utils/` - `firstHeaderValue()` only, used by the two header param
  decorators. See `utils/AGENTS.md`.
- `exceptions/`, `filters/`, `interceptors/`, `types/` - empty placeholders,
  each with its own guide.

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
  input except pipes, or `request.user` except `@CurrentUser()` (which
  returns the JWT strategy's populated user).

## Gotchas

- The throttling guard is not here: `ThrottlerGuard` is the global
  `APP_GUARD` in `app.module.ts`, tuned per-route with `@Throttle` /
  `@SkipThrottle` from `@nestjs/throttler`.
- `ZodValidationPipe` currently returns `safeParse`'s result object instead
  of parsed data; `main.ts` uses the global `StandardSchemaValidationPipe`.
- Empty subdirectories are intentional; add code there only when a second
  module needs it.

## Reference

- Global NestJS rules: `../../AGENTS.md`.

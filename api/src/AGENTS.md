# AGENTS.md

Scope: `api/src/` - bootstrap and module wiring.

## Entry points

- `main.ts` - creates the app (`NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter({ trustProxy: parseTrustProxy(process.env.TRUST_PROXY) }))`, top-level
  `await bootstrap()`):
  - global prefix `api` with `GET health/live` and `GET health/ready`
    excluded, URI versioning, default version `1`
  - `StandardSchemaValidationPipe` as the global validation pipe
    (`app.useGlobalPipes(...)`; it only validates parameters that pass
    `{ schema }`)
  - CORS (origins from the `CORS_ORIGINS` allowlist, credentials on), helmet, cookie-parser
    (library middleware via `app.use(...)`)
  - reads `PORT` via `app.get(ConfigService)` (schema default 4000) and
    listens once; the bootstrap `Logger('Bootstrap')` line is the only log here
- `app.module.ts` - root module, the only place `forRoot()` infrastructure is
  registered:
  - `ConfigModule.forRoot({ isGlobal: true, validate: validateEnv, cache: true })`
  - `ThrottlerModule` (60 requests/minute) plus two global `APP_GUARD`s in
    order: `ThrottlerGuard`, then `JwtAuthGuard` (honors `@Public()`; the
    Passport `'jwt'` strategy lives in `modules/admin/auth/jwt.strategy.ts`)
  - `EventEmitterModule.forRoot()`, `ScheduleModule.forRoot()`,
    `IdempotencyModule.forRoot({ allowInMemoryStorage: true })` (registered,
    not yet used by any handler - do not register a second instance)
  - imports `PrismaModule` (global), `HealthModule`, `AdminModule`,
    `QuoteFormModule`, and the feature modules
    `CatalogModule`, `GalleryModule`, `InquiriesModule`, `LocationsModule`,
    `NotificationsModule`, `ReviewsModule`, `TelegramWorkflowModule`,
    `UploadsModule`, `VerificationModule`
  - applies `LoggerMiddleware` to `'{*splat}'` via `NestModule.configure`

## Folder map

- `common/` - cross-cutting Nest primitives (not a module itself).
- `config/` - env schema and validation.
- `database/` - global Prisma module/service.
- `health/` - Terminus health endpoints; lives at `src/` level, not in
  `modules/`, because it is infrastructure, not a feature.
- `integrations/` - third-party adapters: `nominatim/`, `resend/`, `storage/`,
  `telegram/`.
- `modules/` - feature modules.
- `shared/` - framework-free utilities (currently unused).

## Rules

- New feature module: register it in `app.module.ts` imports. Nothing is
  picked up by folder scanning.
- Global middleware goes through `NestModule.configure` here. Library
  middleware (helmet, cookie-parser) stays as `app.use(...)` in `main.ts`;
  never mix the two places for one concern.
- Register `APP_GUARD`/`APP_PIPE`/`APP_FILTER`/`APP_INTERCEPTOR` tokens here
  only, and only for genuinely app-wide behavior. The global guards today are
  `ThrottlerGuard` then `JwtAuthGuard`; the global pipe is set in `main.ts`, not here - do not
  register `StandardSchemaValidationPipe` in both.
- `JwtAuthGuard` extends `AuthGuard('jwt')` and depends on the Passport JWT
  strategy in `modules/admin/auth/jwt.strategy.ts`: removing that provider (or the
  guard registration) breaks route protection app-wide - keep them together.
- This folder is wiring only: no business logic, controllers or providers
  beyond bootstrap and the root module.

## Gotchas

- `CORS_ORIGIN` schema default is
  `http://localhost:3000` (exact
  origins only, no wildcard/path); CORS is browser policy, never authz.
- Health routes are the only prefix/version escapees: excluded from `api`
  and `VERSION_NEUTRAL`, so they answer at `/health/live` and `/health/ready`.
  Changing the exclusion in `main.ts` without the controller (or vice versa)
  silently moves them.

## Reference

- Global NestJS rules: `../AGENTS.md`.

# ARCHITECTURE.md

Scope: how the pieces inside `api/` connect — boot, module wiring, request
and data flow. Per-folder rules live in the nearest `AGENTS.md`; this file is
the whole-`api/` map. External systems appear only as boundary boxes.

## System map

```mermaid
flowchart TB
    Client["HTTP / WebSocket client<br/>(boundary)"]
    PG["Postgres<br/>(boundary)"]

    Main["main.ts<br/>bootstrap"]
    App["AppModule<br/>(root)"]
    Config["@nestjs/config<br/>global, validated"]
    Throttle["ThrottlerModule<br/>60/min + global guard"]
    Logger["LoggerMiddleware<br/>{*splat}"]

    PrismaMod["PrismaModule<br/>@Global"]
    PrismaSvc["PrismaService<br/>db + close()"]
    Db["prisma/db.ts<br/>singleton client"]
    Contract["prisma/contract.prisma<br/>→ contract.json/d.ts (generated)"]

    Auth["AuthModule"]
    AuthCtrl["AuthController<br/>/auth/*"]
    AuthSvc["AuthService<br/>(stubs)"]
    JwtStrat["JwtStrategy<br/>(Passport jwt)"]
    Common["common/<br/>guards · decorators · pipes"]

    Notif["NotificationsModule<br/>gateway + service (empty)"]
    Empty["integrations/ · shared/<br/>(empty, unwired)"]

    Client --> Main --> App
    App --> Config & Throttle & PrismaMod & Auth & Notif
    App --> Logger
    PrismaMod --> PrismaSvc --> Db --> PG
    Contract -. "bun run contract:emit" .-> Db
    Auth --> AuthCtrl --> AuthSvc
    Auth --> JwtStrat --> PrismaSvc
    Common -. "imported by" .-> Auth
    Notif -.-> Empty
```

## Boot sequence (`src/main.ts` → `src/app.module.ts`)

1. `NestFactory.create(AppModule)` instantiates the module graph below.
2. `ConfigModule.forRoot({ isGlobal: true, validate: validateEnv, cache: true })`
   validates env via `src/config/env.schema.ts` (Zod schema). The 0-byte
   `config/configuration.ts` / `config.module.ts` are **not** wired.
3. Global setup in `main.ts`: `StandardSchemaValidationPipe`, prefix `api`,
   URI versioning (default `v1`), CORS from `CORS_ORIGIN` + credentials,
   `helmet()`, `cookie-parser()`.
4. Listens on `PORT` (schema/`main.ts` fallback 4000; root `AGENTS.md` says 3000).

## Module graph

| Module                     | Provides / exports                                                                                                            | Depends on                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `AppModule` (root)         | `APP_GUARD` = `ThrottlerGuard`; `LoggerMiddleware` on `{*splat}`                                                              | `ConfigModule`, `ThrottlerModule`, `PrismaModule`, `AuthModule`, `NotificationsModule` |
| `PrismaModule` (`@Global`) | `PrismaService`                                                                                                               | `prisma/db.ts` singleton                                                               |
| `AuthModule`               | `AuthService`, `JwtStrategy`, `RolesGuard`; `APP_GUARD` = `JwtAuthGuard`; exports `AuthService`, `JwtAuthGuard`, `RolesGuard` | `PassportModule` (jwt), `JwtModule.registerAsync` via `ConfigService`, `common/guards` |
| `NotificationsModule`      | `NotificationsGateway`, `NotificationsService`                                                                                | nothing (gateway injects its own empty service)                                        |
| `common/`                  | **not a module** — classes imported directly by path                                                                          | `modules/auth/types/AuthenticatedUser` (sole sanctioned reverse import)                |

Not connected to anything yet: `integrations/{email,sms,storage}/`, `shared/`,
`common/{exceptions,filters,interceptors,types,utils}/`, `modules/auth/dto/`.

## Request lifecycle

```mermaid
flowchart LR
    Req["Request<br/>/api/v1/..."]
    MW["helmet · cookie-parser<br/>+ LoggerMiddleware"]
    G1["ThrottlerGuard<br/>(global APP_GUARD)"]
    G2["JwtAuthGuard<br/>(global APP_GUARD)"]
    Strat["JwtStrategy.validate<br/>token type + active user?"]
    G3["RolesGuard<br/>only if @UseGuards + @Roles"]
    H["Controller → Service<br/>AuthService (stub)"]
    Res["Response<br/>(Nest default envelope)"]

    Req --> MW --> G1 --> G2 --> Strat --> G3 --> H --> Res
    G2 -. "@Public() skips"
```

1. **Middleware** — helmet/cookie-parser (Express, `main.ts`), then
   `LoggerMiddleware` (`x-request-id`, one log line on finish).
2. **Guards** — `ThrottlerGuard` (60 req/min) and `JwtAuthGuard` are both
   global `APP_GUARD`s. `@Public()` (login only) skips `JwtAuthGuard` only.
   `JwtStrategy` verifies the Bearer access token (`type === 'access'`),
   loads the user through `PrismaService`, rejects missing/inactive users
   with 401, and sets `request.user: AuthenticatedUser`.
   `RolesGuard` runs only where `@UseGuards(RolesGuard)` + `@Roles(...)`
   are both applied (no route does yet), after `JwtAuthGuard` (403 otherwise).
3. **Pipes** — global `StandardSchemaValidationPipe` (`@Body({ schema })`
   preferred); `ZodValidationPipe` bound per-route on login/change-password
   (known `safeParse` bug — see `src/common/pipes/AGENTS.md`).
4. **Handler** — thin controller → service. No custom filters/interceptors/
   exceptions are registered, so Nest's default error envelope applies.
   Auth routes repeat `@UseGuards(JwtAuthGuard)` — redundant with the global
   registration, harmless, do not copy.
5. **WebSocket path** — `NotificationsGateway` (`@WebSocketGateway()`, no
   handlers, no auth) is parallel to HTTP, not in the pipeline above.

## Data flow

```mermaid
flowchart LR
    Schema["prisma/contract.prisma<br/>hand-edited source of truth"]
    Emit["bun run contract:emit<br/>prisma contract emit"]
    Gen["contract.json + contract.d.ts<br/>generated — never edit"]
    Db["prisma/db.ts<br/>contractFromJson + postgres(DATABASE_URL)"]
    Svc["PrismaService.db<br/>(global)"]
    Use["JwtStrategy<br/>db.orm.user.findUnique"]
    PG[("Postgres")]

    Schema --> Emit --> Gen --> Db --> Svc --> Use --> PG
    Svc -. "onModuleDestroy → db.close()" .-> Db
```

- `db.ts` reads `DATABASE_URL` via dotenv directly — the one exception to
  "never `process.env` in feature code". Feature code injects the global
  `PrismaService` and queries `prisma.db.orm.*`.
- `JwtModule` secrets/expiry come from `ConfigService` (`env.schema.ts`);
  nothing issues tokens yet — `AuthService.login()` etc. are empty stubs,
  so the verify side (strategy + guard) exists ahead of the issue side.

## Dependency rules (who may import whom)

- Feature modules → `database/` (global), `config/` (global), `common/`.
- Feature module → feature module: forbidden except exported providers
  (`AuthModule` exports its guards + `AuthService`).
- `common/` → `modules/` forbidden except the `AuthenticatedUser` type.
- `integrations/` (future adapters) will be called by modules, never the reverse.

## Known disconnects (verify before cross-module edits)

- Resolved in M1: `Employee` in `contract.prisma` carries `role` + `status`
  (`active`/`inactive`) with UUID ids, and `prisma.config.ts` points at
  `./prisma/contract.prisma` correctly. (Older notes about a `User` model
  and `RolesGuard` described a previous scaffold — the code has neither.)
- `JwtAuthGuard` is intentionally not registered until the M2 JWT strategy
  lands in the same change; `PermissionsGuard` is already global and fails
  closed on routes without `@RequirePermission()`.
- `AllExceptionsFilter` is the global `APP_FILTER` (standard error body);
  `HealthModule` is imported in `AppModule` and `/health/ready` DB-pings
  via `DatabaseHealthIndicator`.
- Feature modules other than `access` are still empty stubs — future work
  per milestone, not current flow. `PORT` defaults to 4000 (schema +
  `ConfigService` in `main.ts`).

## Reference

- Per-folder rules: nearest `AGENTS.md` (start at `src/AGENTS.md`).
- Global NestJS rules: [`AGENTS.md`](./AGENTS.md).

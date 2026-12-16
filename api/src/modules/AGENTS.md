# AGENTS.md

Scope: `api/src/modules/` - feature modules, one folder per business capability.

## Feature module recipe

1. Create `modules/<name>/` with `<name>.module.ts`, `<name>.controller.ts`,
   `<name>.service.ts` (`nest g resource <name>`; drop the generated spec
   files only if you replace them with real Vitest specs beside the code).
2. Validate input with a Zod schema in the module folder
   (`<name>.schema.ts`) bound via `@Body({ schema })` / `@Query({ schema })`,
   the input type exported with `z.infer`.
3. Import the adapter/feature modules whose exported providers you inject. 
   Never inject a provider
   whose module you did not import.
4. Register the module in `app.module.ts` imports.
5. Export providers only when another module needs them (current exports:
   `VerificationService`, `RequestWorkflowService`, `NotificationsService`).

## Conventions (strict)

- Controller: `@Controller('<name>')` (plain string - the `api` prefix and
  URI version `1` come from `main.ts`; never hardcode them, and never use
  `VERSION_NEUTRAL` outside `health/`). Thin: parse/enrich from the request,
  delegate to the service, return its result.
- Open routes: `@Public()` on every genuinely unauthenticated handler. It
  bypasses the globally registered `JwtAuthGuard`; it does not affect
  throttling. Never put it on an admin route.
- Status codes: POST handlers default to 201 - override with
  `@HttpCode(HttpStatus.OK)` where the action is not a creation
  (verification, locations, telegram webhook), and keep explicit
  `@HttpCode(HttpStatus.CREATED)` on true creations.
- Throttling: the global guard allows 60/min. Tighten per route with
  `@Throttle({ default: { limit, ttl } })` (locations: 10/min); never use
  `@SkipThrottle()` on a feature route (health only).
- Request-context values enter via param decorators only (`@ClientIp()`,
  `@UserAgent()` in `common/decorators/`), merged into the validated input in
  the controller - no header reads in services.
- Service: `@Injectable()` singleton, constructor-injected `PrismaService` /
  adapter services / exported cross-module services, `new Logger(Class.name)`.
  Business rules, Prisma queries, and transactions live here; responses are
  mapped through the module's Zod response schema where the service defines
  one (catalog, gallery).
- Cross-module effects: after a transaction commits, `emitAsync` the domain
  event (`<name>.events.ts` payload, `satisfies` the exported interface) and
  swallow+log listener-emit failures in the emitter - never fail a committed
  write because notification failed, and never call another feature's service
  directly to produce a side effect an event models. Listeners are
  `@Injectable()` providers with `@OnEvent(...)` methods in the consuming
  module (notifications, verification), never in controllers.
- Scheduled work: `@Cron(...)` methods on an `@Injectable()` provider in the
  owning module (notifications re-alert, every 15 min), guarded against
  overlapping runs; logic lives in the module's service, the cron class only
  triggers and logs.
- WebSocket: gateways (`@WebSocketGateway`, `@WebSocketServer`) emit
  server-to-client only today; no client handlers, no auth. Never reuse HTTP
  guards/pipes/decorators in a gateway.

## Boundaries

- Business logic here; cross-cutting primitives in `common/`; external
  providers in `integrations/`; pure helpers in `shared/` or colocated in the
  owning module.
- No cross-imports between feature modules except: importing the owner module
  to inject its **exported** providers, and type-only imports of
  `*.events.ts` payloads. Injecting a non-exported provider across modules
  must fail DI - that failure is the boundary working, not a bug to bypass.

## Gotchas

- `verification/` is the validation exception: plain `@Body()` with the
  schema enforced by `schema.parse(...)` inside the service. New routes must
  use `@Body({ schema })`; copy the exception only when the service must
  normalize input before parsing.
- `telegram-workflow/` reads its webhook payload unvalidated
  (`@Body()` typed as `TelegramUpdatePayload`) and authenticates by the
  secret header in the controller. Do not add `@Body({ schema })` there
  without handling Telegram's full update shapes.
- `inquiries` requires a consumed verified-email token before creating
  anything, and media `url` values must be presign keys
  (`requests/<uuid>-…`), enforced by schema regex - do not loosen either.
- Keep queries in sync with `prisma/contract.prisma` via `contract:emit`;
  see `../../prisma/AGENTS.md`.

## Reference

- Global NestJS rules: `../../AGENTS.md`.

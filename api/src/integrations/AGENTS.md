# AGENTS.md

Scope: `api/src/integrations/` - third-party service adapters.

## Rules

- Wrap the SDK in an `@Injectable()` service inside its own module; export
  only the provider's own types and methods. Keep SDK types and raw provider
  payloads inside the adapter - feature modules consume the adapter's types
  (`ReverseGeocodeResult`, `TelegramUpdatePayload`, presigned URL strings),
  never SDK/client response objects.
- Construct external clients once, in the constructor, from `ConfigService`
  (`get` / `getOrThrow` per `../config/AGENTS.md`); store as `private readonly`.
  Never `new` an SDK client per method, and never read `process.env`.
- HTTP providers use `@nestjs/axios` `HttpModule.register(...)` in the module
  and `HttpService` + `lastValueFrom(...)` in the service. Timeouts are set at
  registration (5s nominatim, 10s telegram), never per call site.
- Errors: throw plain `Error` with provider detail (status/description, no
  secrets) from the adapter; the calling service translates to an HTTP
  exception. Returning `null`/`false` is reserved for "provider says not
  found / not configured" - never for transport failures.
- Stateful adapters (cache, rate-limit queue) rely on default singleton
  scope. Never request-scope them - state must survive across requests and
  resets only on restart.
- No business logic and no Prisma access here - orchestrate in `modules/`
  (e.g. telegram update dedup lives in the workflow service, not the adapter).
- Do not create speculative abstractions for providers that do not exist yet.

## Reference

- Global NestJS rules: `../../AGENTS.md`.

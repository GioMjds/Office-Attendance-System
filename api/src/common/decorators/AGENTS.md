# AGENTS.md

Scope: `api/src/common/decorators/` - reusable custom decorators.

## In this codebase

- `@Public()` (`public.decorator.ts`, key `IS_PUBLIC_KEY`): `SetMetadata`
  factory. Applied on every open route today - catalog, gallery, inquiries,
  locations, uploads, verification, telegram webhook, and class-level on
  health. It is the intent marker for "no auth required".
- `@ClientIp()` (`client-ip.decorator.ts`): param decorator returning the
  first `x-forwarded-for` entry (via `../utils/first-header-value.ts`), or
  `undefined`. The decorator itself returns the raw first forwarded IP. Its
  consumers differ: `verification.controller.ts` (`send`) passes it to
  `VerificationService`, which SHA-256-hashes it before storing it in the
  `ipHash` audit field (and before counting the per-IP send budget);
  `inquiries.controller.ts` stores the raw value in `Request.ipHash` - that
  naming debt is still open there.
- `@UserAgent()` (`user-agent.decorator.ts`): param decorator returning the
  trimmed first `user-agent` header value, or `undefined`. Used in
  `inquiries.controller.ts`.
- `@Cookie('name')` (`cookie.decorator.ts`): param decorator returning the
  named cookie's value, or `undefined`. Reads `req.cookies` when
  cookie-parser ran, else parses the raw `Cookie` header, so it never
  throws. Used by `auth.controller.ts` for the httpOnly refresh cookie.

`@CurrentActor()` (`current-actor.decorator.ts`) returns the JWT strategy's
`req.user` as `AuthenticatedActor` (`{ employeeId, role }` from
`../types/permissions.ts`) and throws 401 when no actor is present. Team
membership is never on the actor — `ScopeService` (in `modules/access/`)
decides whose data. `@RequirePermission()` (`require-permission.decorator.ts`)
is the metadata decorator `PermissionsGuard` reads; every non-public route
must declare it (the guard fails closed otherwise, `@Public()` excepted).

## Use

```ts
@Public()
@Post('presign')
presign(@Body({ schema: presignUploadSchema }) body: PresignUploadInput) {}

@Public()
@Post('new')
create(
  @Body({ schema: createInquirySchema }) body: CreateInquiryInput,
  @ClientIp() ipHash: string | undefined,
  @UserAgent() userAgent: string | undefined,
) {}
```

## Rules

- `@Public()`: only for genuinely unauthenticated routes. It sets metadata
  only - it disables nothing by itself today because `JwtAuthGuard` is not
  registered, and it never disables throttling. Still apply it to every open
  route so the route stays correct if auth is wired later; never present it
  as the security mechanism for a route.
- Param decorators: `createParamDecorator((_data, ctx) => ...)` with
  `ctx.switchToHttp().getRequest<Request>()`. HTTP-only - they throw in
  WebSocket/RPC contexts, so never reuse them in the notifications gateway.
  Missing optional headers return `undefined`; they must never throw.
- `@ClientIp()` trusts `x-forwarded-for`. It is an audit/attribution value
  only: never use it for authorization, abuse decisions, or identity unless a
  trusted proxy is proven to set it. `@ClientIp('key')`/`@UserAgent('key')`
  data arguments are ignored by the current implementations - do not invent
  semantics for them without changing the decorator.
- Metadata decorators: one key constant (`IS_PUBLIC_KEY`) exported beside the
  factory; consumers read via `Reflector.getAllAndOverride` with the handler
  before the class, so a handler-level setting overrides a class-level one.
- No business logic, Prisma, service calls, config reads, or input validation
  in decorators. Param decorators only read the request.

## Add new

- Metadata: `export const KEY = '...'` + factory returning `SetMetadata(KEY, value)`.
- Param: `createParamDecorator(...)`; keep the unused data parameter named
  `_data: unknown` to match the existing two.
- One decorator per file: `<name>.decorator.ts` (singular, matching all three
  existing files); import with the `.js` suffix.

## Reference

- Parent: `../AGENTS.md`. Global NestJS rules: `../../../AGENTS.md`.

# AGENTS.md

Scope: api/src/common/middleware/ - LoggerMiddleware and the request lifecycle.

## In this codebase

- LoggerMiddleware (logger.middleware.ts): one log line per request with x-request-id header. Runs via app.use() in main.ts alongside helmet and cookie-parser.
- Global middleware order: helmet 915 cookie-parser 915 915 LoggerMiddleware 915 ThrottlerGuard 915 PermissionsGuard 915 validation pipes 915 handler.

## Rules

- Add only cross-cutting concerns that apply to every request. Per-feature middleware belongs in a feature module interceptor or guard, not here.
- Never console.log in src/ � use the injected Logger instance instead. The linter flags ad-hoc console statements.
- If you add a new app.use(...) in main.ts, ensure it runs in the correct order relative to helmet, cookie-parser and LoggerMiddleware.

## Gotchas

- The global ThrottlerGuard runs after middleware, regardless of where you register middleware in main.ts. Do not throttle inside middleware; use @Throttle / @SkipThrottle decorators on routes instead.
- x-request-id is generated once per request; do not overwrite it in subsequent middleware.

## Reference

- Global NestJS rules: ../../AGENTS.md.

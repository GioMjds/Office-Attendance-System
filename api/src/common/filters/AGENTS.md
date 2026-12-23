# AGENTS.md

Scope: api/src/common/filters/ - AllExceptionsFilter, the global APP_FILTER.

## In this codebase

- AllExceptionsFilter maps every error to { statusCode, code, message, details? }. It is the global APP_FILTER registered in src/app.module.ts.
- Unhandled Error instances become a generic, logged 500. Known errors (e.g. DomainException) are mapped with their stable code.

## Rules

- Register error-related APP_* tokens only in src/app.module.ts; never add APP_FILTER in module-level configure() -- the global one covers everything.
- If you need a custom error shape, extend DomainException and its code; do not format the error body manually in the handler.
- The filter runs after the pipeline (guards -> pipes -> handler). Do not assume validated input or request.user availability inside it.

## Gotchas

- @Public() routes still pass through AllExceptionsFilter. Do not try to skip the filter for specific routes -- use @Public() at the controller/guard level instead.
- Do not add try/catch wrapping around every handler just to re-throw; let Nests error boundary handle it, and only add context when you need to translate a specific error type.

## Reference

- Global NestJS rules: ../../AGENTS.md.

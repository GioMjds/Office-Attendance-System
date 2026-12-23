# AGENTS.md

Scope: api/src/common/errors/ - DomainException and the global error handling pattern.

## In this codebase

- DomainException (domain.exception.ts) wraps a stable code and HTTP status; the global AllExceptionsFilter maps every error to { statusCode, code, message, details? }.
- Business-rule violations (e.g. PERMISSION_DENIED, VALIDATION_FAILED) throw DomainException from service code. HttpExceptions from HTTP-boundary code only.

## Rules

- Throw DomainException with a stable code for business violations; never embed codes, tokens, secrets, SQL or stacks in HttpException messages (client-visible).
- The global AllExceptionsFilter (APP_FILTER) maps unknown Error instances to a generic, logged 500 � never rely on it to sanitize secrets; prevent the leak in the first place.
- HttpException messages are client-visible. Never put secrets, tokens or SQL in them.

## Gotchas

- AllExceptionsFilter turns unrecognized Error into a generic 500. If you need a specific code, throw DomainException instead of plain Error.
- Do not use console.log in src/ � it is caught by the linter and flagged as a rule violation.

## Reference

- Global NestJS rules: ../../AGENTS.md. Parent: ../AGENTS.md.

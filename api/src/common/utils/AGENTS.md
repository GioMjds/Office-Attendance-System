# AGENTS.md

Scope: `api/src/common/utils/` - small pure helpers shared across modules.

## In this codebase

- `firstHeaderValue(value: string | string[] | undefined)` (`first-header-value.ts`):
  returns the first header value trimmed, or `undefined`. Used by both header
  param decorators (`ClientIp`, `UserAgent`). Node lower-cases header names
  and Express `req.headers` is a plain object - access via
  `req.headers['x-forwarded-for']`, never Fetch `Headers.get()`.

## Rules

- Add only when the same logic is needed by 2+ modules. Single-use helpers
  stay in their module folder (e.g. `modules/locations/municipality-match.ts`),
  even if generic-looking.
- Pure functions: same input -> same output, no Nest decorators, no DI, no
  Prisma, no `ExecutionContext`, no imports from `modules/` (prevents cycles).
  Needs request/metadata access -> belongs in `decorators/`, `guards/` or a
  pipe, not utils.
- No business rules (pricing, eligibility, role policy). Utils manipulate
  data shapes; modules decide meaning.
- Deterministic, side-effect-free where possible. Anything writing logs, DB
  or HTTP is not a util.
- One helper per file: `<name>.util.ts` (the existing file is
  `first-header-value.ts` - match existing import paths), named exports. Test
  beside it: `<name>.util.spec.ts` (Vitest).

## Gotchas

- Framework-free helpers with zero Nest coupling may belong in
  `api/src/shared/` instead - this folder is for helpers used by `common/`
  primitives or multiple modules. Pick one home, do not duplicate.
- HTML-escaping is currently copy-pasted in three places
  (`integrations/resend/resend.service.ts`, `modules/notifications/`,
  `modules/telegram-workflow/`). Never add a fourth copy; consolidate into a
  util here when next touching those files.
- Do not use utils as a dumping ground to avoid deciding ownership.

## Reference

- Parent: `../AGENTS.md`. Global NestJS rules: `../../../AGENTS.md`.

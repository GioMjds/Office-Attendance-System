# AGENTS.md

Scope: `api/src/database/` - Prisma access for Nest. Two files:
`prisma.module.ts` (`@Global()` module exporting `PrismaService`) and
`prisma.service.ts` (injectable wrapper exposing the singleton client from
`api/prisma/db.ts` as the readonly `db` property).

## Rules

- Inject `PrismaService`; query via `prisma.db` (for example
  `this.prisma.db.orm.public.<tablename>.where({ active: true }).select('id', 'name').all()`).
  The builder chain - `where` / `whereUnique` / `select` / `orderBy` / `limit`
  terminated by `all()` or `first()` - is the only query style in this
  codebase; there is no repository layer and no raw SQL in `src/`.
- Keep it global: feature modules must not import `PrismaModule`. Removing
  `@Global()` breaks every feature module at once.
- Multi-write operations that must commit together go through
  `prisma.db.transaction(async (tx) => ...)` with all writes on `tx.orm.*`
  (inquiry creation; workflow transition + its `RequestEvent`). Never split
  such writes across separate awaits outside a transaction.
- No schema definitions, migrations or raw SQL here - those live in
  `api/prisma/`. Services map rows to Zod response schemas before returning
  them from HTTP handlers.

## Lifecycle

- `PrismaService` implements only `OnModuleDestroy`: `await this.db.close()`
  on shutdown. There is no connect/`OnModuleInit` step - the client connects
  lazily via the singleton in `prisma/db.ts`.
- One shared connection client. Do not create another `postgres()` client,
  do not close per request, and do not scope the provider per-request
  (default singleton scope is load-bearing here).

## Reference

- Global NestJS rules: `../../AGENTS.md`. Schema/client: `../../prisma/AGENTS.md`.

# AGENTS.md

Scope: api/prisma/ - Prisma access for Nest. Contains contract.prisma, contract.json/d.ts (generated), prisma.module.t (@Global()) and prisma.service.ts (injectable wrapper).

## In this codebase
- Inject PrismaService; query via prisma.db (e.g. this.prisma.db.orm.user.findUnique({ where: { id } })). The builder chain — where / whereUnique / select / orderBy / limit — is the only query style; no raw SQL in src/.
- contract.prisma is the hand-edited source of truth; prisma contract emit generates contract.json ? contract.d.ts. Never edit the .d.ts directly.

## Rules
- Inject PrismaService; query via prisma.db. Never import PrismaModule from feature modules — it is @Global() and breaks every feature at once if removed.
- Use prisma.db.transaction(...) for multi-write operations that must commit together (e.g. inquiry creation; workflow transition + its RequestEvent).
- Map rows to Zod response schemas before returning from HTTP handlers. Never return raw Prisma objects from controllers.

## Gotchas
- One shared connection client. Do not create another postgres() client, do not close per request, and do not scope the provider per-request (default singleton scope is load-bearing here).
- OnModuleDestroy only: await this.db.close() on shutdown. No OnModuleInit / connect step — client connects lazily via the singleton in prisma/db.ts.

## Reference
- Global NestJS rules: ../../AGENTS.md. Schema/client: ../../prisma/AGENTS.md.

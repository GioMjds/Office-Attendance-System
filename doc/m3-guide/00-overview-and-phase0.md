# M3 manual coding guide — 00: overview & Phase 0

You are implementing M3 (schedules + attendance) by hand. This guide gives
**complete code for every file, in the order you should write it**, with a
checkpoint at each step. Write the code yourself; run the checkpoint before
moving on. Companion docs: intent (`doc/intent/schedules-attendance.md`),
plan (`doc/m3-schedules-attendance-plan.md`), spec (`doc/02-functional-specs.md`).

Order of work:

| Part      | You write                                 | Checkpoint                            |
| --------- | ----------------------------------------- | ------------------------------------- |
| 00 (this) | verify DBs + tables                       | test DB initialized                   |
| 01        | schedules module                          | `bun run build` + schedules e2e green |
| 02        | calculator + shift window (test-first)    | calculator spec green                 |
| 03        | attendance module (punch, reads, nightly) | build green                           |
| 04        | fake clock, e2e suites, seed              | full suite green                      |

## Conventions to copy (all verified in existing code)

Study these files first — your new modules mirror them:

- `api/src/modules/departments/*` — simplest CRUD module (schema/service/controller).
- `api/src/modules/employees/employees.service.ts` — transactions + audit,
  `forUpdate()` row locks, scope filtering, `404`-not-`403` reads, stable
  `DomainException` codes, `conflictOr` unique-violation mapping.
- `api/src/modules/audit/audit.service.ts` — `record(tx, …)` and the exported
  `DbTransaction` type your services will import.
- `api/test/employees.e2e-spec.ts` — e2e style: login once in `beforeAll`,
  reuse tokens, assert error **codes**.

Rules that apply throughout:

- ESM with `.js` import suffixes; constructor injection only; singleton services.
- Input via Zod schemas bound with `@Body({ schema })` / `@Query({ schema })` /
  `@Param('id', { schema })`; responses mapped through Zod response schemas.
- Every route gets `@RequirePermission(...)`; `@CurrentActor()` gives
  `{ employeeId, role }`. No `@Public()`, no `DELETE` endpoints.
- Multi-write operations in `prisma.db.transaction(async (tx) => …)`, all
  writes on `tx.orm.*`.
- **Query builder discipline:** this guide only uses builder methods already
  proven in your code — `where({…})` objects, `where((x) => …)` with
  `and`/`or` from `@prisma/orm-postgres/orm-client`, `.eq()`, `.neq()`,
  `.isNull()`, `.orderBy(…).asc()/.desc()`, `.limit()/.offset()/.all()/.first()`,
  `.create()`, `.where({id}).update()`, `.forUpdate().first()`,
  `.aggregate((a) => ({ n: a.count() }))`. Range/set filtering (`>=`, `IN`) is
  done in JS after an equality fetch — at MVP scale (≤ ~200 employees) the
  fetched sets are tiny (one employee's assignments, all pay periods).
  If your IDE offers `.gte()`/`.in()` and you confirm they typecheck, you may
  push filters down later; it is not required.

## Phase 0 — verify the ground (30 min)

Everything in M3 already exists in the contract, so this phase only confirms
your databases match it. Run from `api/` in PowerShell:

```powershell
docker compose up -d db db_test
bun run contract:emit        # contract.json/.d.ts must already match; no diff expected
bun run db:init              # dev DB (uses DATABASE_URL from .env)
$env:DATABASE_URL="postgresql://oas:oas@localhost:5433/oas_test"
bun run db:init              # test DB
Remove-Item Env:DATABASE_URL
bun run migration:status
```

✅ **Checkpoint:** both DBs initialized; `migration:status` clean. (The e2e
harness truncates tables but assumes they exist — this step creates them.)

Two decisions baked into the guide code (no spike needed):

1. **Per-employee lock = employee row lock.** Inside a transaction,
   `tx.orm.public.Employee.where({ id }).forUpdate().first()` serializes all
   punch/assignment writes for that employee — same guarantee as the plan's
   advisory lock, using the pattern already proven in `employees.service.ts`.
   (If you later want `pg_advisory_xact_lock`, it belongs in one helper; the
   concurrency tests in part 04 pass under either.)
2. **Cutoff = env var** `ATTENDANCE_CUTOFF_MINUTES` (default 120), wired in
   part 03.

Now write part 01.

# OAS — Architecture and Engineering Discipline

## 1. Style

**Modular monolith** on NestJS: one deployable API, internally split into feature modules with explicit dependency rules. This gives most of the benefits of service boundaries without the operational cost.

Deliberately **not** used: microservices, CQRS, event sourcing, full DDD layering (application/domain/infrastructure folders per module). They add file count and ceremony without solving a problem this system has.

## 2. Design principles

1. **Record raw facts immutably, derive everything else.** Punches and ledger entries are append-only; attendance days and balances are computed from them.
2. **Business rules live in pure TypeScript.** Calculators and validators are plain functions or classes with no Nest decorators and no database access. Services orchestrate; domain code decides.
3. **Separate permission from scope.** "May you do this?" (permission) is different from "to whom?" (scope). Both are enforced.
4. **Validate at the edge, enforce invariants inside.** DTOs reject malformed input; services enforce business rules regardless of caller.
5. **Idempotency by default for writes that can be retried** (punches, grants, recompute).
6. **Make illegal states unrepresentable where cheap**: unique constraints, check constraints, and enums in the database, not only in code.
7. **Simplest sound approach first.** No abstraction until it has two real uses.

## 3. Module layout

```
src/
  main.ts
  app.module.ts
  config/              # env validation, typed config
  database/            # data source, migrations, seeds
  common/
    decorators/        # @CurrentActor, @RequirePermission
    guards/            # JwtAuthGuard, PermissionsGuard
    filters/           # domain exception → HTTP mapping
    time/              # workDate(), timezone helpers (pure)
    pagination/
  modules/
    auth/
    access/            # permission map + ScopeService
    employees/         # employees (offices routes currently served here too)
    offices/           # offices (module exists; routes pending move out of employees, as departments was)
    departments/       # departments (own module since the M2 follow-up)
    schedules/         # shift templates, assignments, holidays (stub until M3)
    attendance/        # punches, attendance days
    leave/             # types, requests, ledger
    periods/           # pay periods, lock, export
    audit/
test/
  e2e/
```

Inside a module:

```
attendance/
  attendance.module.ts
  controllers/
  services/            # orchestration, transactions
  domain/              # pure rules (attendance-calculator.ts)
  entities/
  dto/
  events/
  jobs/
```

## 4. Dependency rules

```
common  ◀── everything may import common
common  ──✕─▶ modules   (never)

foundations:  access, audit, schedules, employees
features:     attendance, leave, periods
```

- Feature modules may import foundation modules.
- **Feature modules do not import each other.** `leave` and `periods` communicate with `attendance` through events.
- `employees` and `schedules` expose read services; nothing outside a module touches its repositories or entities directly.
- Circular imports are treated as a design bug, not worked around with `forwardRef`.
- Enforce with `eslint-plugin-boundaries` or `dependency-cruiser` once M3 starts (optional but recommended).

## 5. Cross-module communication

In-process events via `@nestjs/event-emitter`:

| Event                                | Producer   | Consumer   | Effect                     |
| ------------------------------------ | ---------- | ---------- | -------------------------- |
| `punch.recorded`                     | attendance | attendance | recompute the day          |
| `adjustment.recorded`                | attendance | attendance | recompute the day          |
| `leave.approved` / `leave.cancelled` | leave      | attendance | recompute affected days    |
| `period.locked` / `period.unlocked`  | periods    | attendance | set/clear `locked` on days |

Guarantees and caveats:

- Events are in-process and not durable. The recompute handler is **idempotent**, and a **nightly reconciliation job** recomputes recent days, so a missed event self-heals.
- Handlers that need atomicity with the producer's write are called directly in the producer's transaction instead of via event. Use events only for eventual consistency.

## 6. Data and transactions

- **PostgreSQL**, migrations only (`synchronize: false` outside throwaway local experiments).
- Every write that touches more than one row, or that must write an audit entry, runs in a single transaction.
- Database-level constraints back every uniqueness rule in the spec (employee email, idempotency key, work date, holiday date).
- Overlap rules (schedule assignments, pay periods) use an exclusion constraint or a checked query inside a transaction.
- Timestamps are `timestamptz` in UTC. Dates without time (`work_date`, leave dates) are `date`.

## 7. Time handling

- All conversion goes through `common/time`. No `new Date()` arithmetic elsewhere.
- `workDate(timestampUtc, officeTz, shift)` is the single source of truth for which day a punch belongs to.
- The clock is injectable (`ClockService`) so jobs and calculators are testable with fixed times.

## 8. Security architecture

Authentication: JWT access token carrying only `employeeId` and `role`. Team membership is never put in the token. The refresh token is a JWT signed with a separate secret (unique `jti` per issuance) whose SHA-256 hash is stored server-side; rotation revokes the old row, and reuse of a spent token revokes the employee's whole token family. Transport: the refresh token lives only in an httpOnly cookie scoped to `/api/v1/auth` (`SameSite=Lax`, `Secure` in production) and never in a response body, so frontend code cannot read it; the access token stays a Bearer header held in memory by the client. `JwtAuthGuard`'s strategy reloads the employee from the database on every request and rejects deactivated accounts immediately, so deactivation — and role changes — take effect without waiting for token expiry.

Authorization, four layers:

1. **JwtAuthGuard**: valid token, active employee.
2. **PermissionsGuard** with `@RequirePermission('leave:approve')`: coarse permission check from the role map in code.
3. **ScopeService**: returns a scope descriptor (`self` | `team` | `all`, plus actor id). Repositories apply it to every read and every target-specific write. It has no database dependency.
4. **Domain invariants**: self-approval, locked periods, decision-time eligibility, and similar rules in services.

Additional: helmet, rate-limited login, whitelisted DTOs, response mappers (entities never serialized directly), secrets via environment.

## 9. API conventions

- Base path `/api/v1`.
- OpenAPI generated by `@nestjs/swagger`.
- Pagination: `page`, `limit` with a capped maximum; responses include `total`.
- Errors: one consistent body `{ statusCode, code, message, details? }` where `code` is a stable machine-readable string (for example `LEAVE_OVERLAP`).
- Idempotency: `Idempotency-Key` header required on punch endpoints.
- Unauthorized-vs-hidden: for out-of-scope resources, return `404` rather than `403` where existence itself is sensitive.

## 10. Testing strategy

| Level         | What                                                             | Tooling          | Target                               |
| ------------- | ---------------------------------------------------------------- | ---------------- | ------------------------------------ |
| Unit (domain) | calculator, `workDate`, leave day counter, `ScopeService`        | Vitest           | ≥ 90% on `domain/` and `common/time` |
| Integration   | services + real Postgres: transactions, constraints, idempotency | Vitest + test DB | every service with writes            |
| E2E           | HTTP flows and the **authorization matrix**                      | Vitest + Supertest | all endpoints, all roles             |
| Scenario      | seeded month run, CSV vs fixture                                 | Vitest           | 1 canonical scenario                 |

Tooling note (M1/M2 reality, see ADR-002): Vitest replaces Jest, and lint runs via `oxlint --type-aware` (`bun run lint`), not ESLint. Through M2 the suite is 56 unit tests and 28 e2e tests (auth, employees, guard pipeline) against a disposable `_test` database that is reset per suite.

Rules:

- Calculators are written test-first.
- The test database is separate from the dev database and reset per suite.
- A bug fix starts with a failing test.

## 11. Observability

- Structured logs with a request id on every line.
- Audit log is for business accountability; application logs are for debugging. They are not mixed.
- `GET /health` checks API and database.

## 12. Engineering conventions

- **Git**: short-lived feature branches off `main`, merged when green. Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`).
- **ADRs**: one short markdown file per significant decision in `docs/adr/` (context, decision, consequences). Seeded from the decision log below.
- **Lint/format**: oxlint (type-aware) + Prettier, enforced in a pre-commit hook and CI.
- **CI**: GitHub Actions running lint, unit, and e2e against a Postgres service container.
- **Definition of done** for every module: migrations included, DTOs validated, permissions and scope applied, domain code unit-tested, e2e flow and authz cases covered, Swagger annotated, audit entries where required, README section updated.

## 13. Decision log

| ID  | Decision                                   | Alternative             | Reason                                                                            |
| --- | ------------------------------------------ | ----------------------- | --------------------------------------------------------------------------------- |
| D-1 | Prisma 8 (contract-first) + PostgreSQL     | TypeORM                 | Superseded by `docs/adr/ADR-002-prisma-postgres.md` (M1): contract already models the full MVP schema with DB constraints; type edits + `contract:emit` + `db:init` replace TypeORM migration steps. |
| D-2 | Luxon for time zones                       | date-fns-tz             | Cleaner timezone API; `Temporal` not yet usable in Node.                          |
| D-3 | In-process events                          | Message queue           | One process, one office scale; idempotent handlers plus reconciliation.           |
| D-4 | Hand-rolled permission map + ScopeService  | CASL                    | Five roles, simple rules; CASL only if rules become attribute-heavy.              |
| D-5 | `@nestjs/schedule` for jobs                | BullMQ                  | No distributed workers needed.                                                    |
| D-6 | Single reporting line, direct reports only | Full hierarchy          | Recursive queries and delegation deferred to Phase 2.                             |
| D-7 | Single repo, API first                     | Monorepo with frontend  | Frontend undecided; OpenAPI is the contract.                                      |
| D-8 | Separate request tables per type           | Generic approval engine | Two tables are simpler; extract a shared pattern only when overtime arrives.      |

Each decision is reversible by swapping a module's internals without touching its public service interface.

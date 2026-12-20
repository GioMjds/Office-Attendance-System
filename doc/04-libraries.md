# OAS — Libraries

Principle: use what Nest documents first-class, add a library only when it removes real work, and keep the list short.

> **Status update (M1, see `adr/ADR-002-prisma-postgres.md`):** several rows below were superseded before/at implementation — Prisma 8 contract-first replaces TypeORM, Zod + `StandardSchemaValidationPipe` replaces class-validator, Vitest replaces Jest, and oxlint replaces ESLint. The runtime is Bun with `@nestjs/platform-node`. The table has been corrected where it described the retired choices; the install commands in section 4 are kept for history — use `bun install` and `api/package.json` as the source of truth.

## 1. Runtime

| Library                                                       | Purpose                                            | Why this one                                                            | Alternative                                     |
| ------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------- |
| `@nestjs/config`                                              | Typed, validated environment config                | Official; env validated at startup with a Zod schema                    | —                                               |
| `@prisma/orm-postgres` (Prisma 8) + `pg`                      | ORM and PostgreSQL driver                          | Contract-first schema with DB constraints modeled up front; see ADR-002 | TypeORM (original choice, superseded)           |
| `zod`                                                         | DTO validation and transformation                  | Standard Schema via Nest's `StandardSchemaValidationPipe`               | `class-validator` (original choice, superseded) |
| `@nestjs/jwt`, `@nestjs/passport`, `passport`, `passport-jwt` | JWT authentication                                 | Documented, widely understood                                           | Custom guard with `jose`                        |
| `argon2`                                                      | Password and refresh-token hashing                 | Modern default; prebuilt binaries on Windows                            | `bcrypt`                                        |
| `@nestjs/event-emitter`                                       | In-process domain events                           | Decouples feature modules                                               | None needed at this scale                       |
| `@nestjs/schedule`                                            | Cron jobs (absent marking, grants, reconciliation) | Official, decorator-based                                               | BullMQ (only if distributed)                    |
| `luxon`                                                       | Timezone-safe date/time arithmetic                 | Clear zone handling, DST-aware                                          | `date-fns-tz`                                   |
| `@nestjs/swagger`                                             | OpenAPI docs                                       | Official; later generates a typed frontend client                       | —                                               |
| `@nestjs/throttler`                                           | Rate limiting (login)                              | Official                                                                | `express-rate-limit`                            |
| `helmet`                                                      | Secure HTTP headers                                | Standard                                                                | —                                               |
| `csv-stringify`                                               | CSV export                                         | Small, streaming-friendly                                               | `fast-csv`                                      |

Optional after the MVP: `nestjs-pino` (structured logging with request ids). Until then, Nest's built-in `Logger` plus a request-id middleware is enough.

## 2. Development and testing

| Library                                            | Purpose                                             |
| -------------------------------------------------- | --------------------------------------------------- |
| `vitest`, `supertest`                              | Unit and e2e tests                                  |
| `@faker-js/faker`                                  | Seed and fixture data                               |
| `oxlint`, `prettier`                               | Lint (type-aware) and format                        |
| `husky`, `lint-staged`                             | Pre-commit checks                                   |
| `eslint-plugin-boundaries` or `dependency-cruiser` | Enforce module dependency rules (optional, from M3) |
| `@types/passport-jwt`, `@types/luxon`              | Type definitions                                    |

Phase 2 candidates: `testcontainers` (disposable Postgres per test run), `fast-check` (property-based tests for the calculator), `@nestjs/terminus` (richer health checks).

## 3. Infrastructure tooling

- **WSL Docker** for PostgreSQL (and the test database) via `docker-compose.yml`.
- **GitHub Actions** for CI with a Postgres service container.
- An HTTP client of your choice (Swagger UI, Insomnia, Bruno, or VS Code REST Client files) for manual testing.

## 4. Install commands

```bash
# Create the project
npm i -g @nestjs/cli
nest new oas-api --strict --package-manager npm
cd oas-api

# Runtime dependencies
npm i @nestjs/config @nestjs/typeorm typeorm pg \
      class-validator class-transformer \
      @nestjs/jwt @nestjs/passport passport passport-jwt argon2 \
      @nestjs/event-emitter @nestjs/schedule \
      @nestjs/swagger @nestjs/throttler helmet \
      luxon csv-stringify

# Dev dependencies
npm i -D @types/passport-jwt @types/luxon @faker-js/faker husky lint-staged
```

## 5. Frontend (undecided)

Decide by the end of M4. Selection criteria: the framework you most want practice in, good typed-client generation from OpenAPI, and a mature data-fetching/caching story. Whatever is chosen, generate the API client from the Swagger document (for example with `openapi-typescript`) so the contract stays single-sourced.

## 6. Explicitly not used (and why)

| Library / pattern                 | Reason to skip                                                                     |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| CASL                              | Rules are simple; hand-rolled map plus scope service is easier to explain and test |
| `@nestjs/cqrs`                    | No read/write model split needed                                                   |
| BullMQ / Redis                    | No distributed workers in the MVP                                                  |
| GraphQL                           | REST + OpenAPI is enough and keeps the focus on module design                      |
| Passport local/session strategies | JWT only                                                                           |

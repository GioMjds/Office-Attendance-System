# Office Attendance System (OAS)

A shift-aware time & attendance system: employees clock in/out against
their assigned shifts, leave is requested and approved against a
ledger-backed balance, and HR closes each month by locking a pay
period and exporting payroll-ready CSV. Everything sensitive is
written to an audit trail, and every read is role- and scope-checked.

Status: **MVP complete (`v0.1.0`)** — backend API plus a web frontend
thin slice. Phase 2 (corrections, edge-case hardening, geofencing,
notifications) is planned in [`doc/06-roadmap-phase-2.md`](doc/06-roadmap-phase-2.md).

## Architecture

```
web/ (Vite + React + TanStack Router)          api/ (NestJS modular monolith)
┌──────────────────────────────┐   Bearer JWT  ┌───────────────────────────────┐
│ Login · clock widget · leave │ ────────────► │ auth · access · employees     │
│ Manager inbox · HR admin     │   httpOnly    │ offices · departments         │
└──────────────────────────────┘   refresh     │ schedules · attendance · leave│
                                               │ periods · audit               │
                                               └──────┬────────────────────────┘
                              Prisma 8 (contract)   │  in-process events
                                          ┌───────────▼───────────┐
                                          │ PostgreSQL 16         │
                                          └───────────────────────┘
```

- One deployable API (`api/`), feature modules under `api/src/modules/`;
  cross-cutting primitives (guards, time, errors, pagination) in
  `api/src/common/` ([ADR-001](doc/adr/ADR-001-modular-monolith.md)).
- Authorization is permission × scope: `@RequirePermission` +
  `PermissionsGuard` (fails closed) and `ScopeService` (self / team /
  all) — pinned for every route by the authorization-matrix e2e suite
  ([ADR-006](doc/adr/ADR-006-d4-permission-map-scope.md)).
- Attendance days are _derived_ by a pure calculator from punches + a
  shift snapshot; nightly reconciliation repairs any drift
  ([ADR-005](doc/adr/ADR-005-d3-in-process-events.md)).
- Leave balances are the sum of an append-only ledger — never a stored
  counter.

## Setup (5 commands)

```bash
git clone <repo-url> oas && cd oas/api
bun install && cp .env.example .env   # then fill in real secrets
docker compose up -d                  # PostgreSQL 16 (dev 5432, test 5433)
bun run db:init && bun run seed       # schema + demo company
bun run start:dev                     # API on http://localhost:4000 · docs at /docs
```

Frontend (optional): `cd ../web && bun install && bun run dev` → http://localhost:3000

## Demo credentials

Seeded by `bun run seed` (idempotent). All accounts share the password
`ChangeMe123!` (override with `SEED_ADMIN_PASSWORD`; `SEED_ADMIN_EMAIL`
overrides the HR email) — demo only, never use in a shared environment.

| Account                  | Email                                   | Role / notes                       |
| ------------------------ | --------------------------------------- | ---------------------------------- |
| Harriet Reyes            | `hr@oas.local`                          | HR admin                           |
| System Admin             | `admin@oas.local`                       | Super admin                        |
| Paula Lim                | `payroll@oas.local`                     | Payroll (locked periods + exports) |
| Maya Santos              | `maya@oas.local`                        | Manager A (EMP-001…005)            |
| Marco Dela Cruz          | `marco@oas.local`                       | Manager B (EMP-006…010)            |
| Demo Employee            | `employee@oas.local`                    | EMP-001                            |
| Ben Aquino … Jay Pascual | `emp002@oas.local` … `emp010@oas.local` | EMP-002…010 (009/010 night shift)  |

## Tests

```bash
cd api
bun run test          # unit tests (Vitest)
bun run test:e2e      # e2e: features, authorization matrix, full-month scenario
bun run build         # production build
bun run lint          # oxlint (type-aware)
bunx prisma db init --db "postgresql://oas:oas@localhost:5433/oas_test"  # test-DB schema (e2e)
```

The e2e suite includes the role × endpoint × {self, report, stranger}
authorization matrix and a full-month scenario (10 employees, day +
overnight shifts, leave, nightly reconciliation, lock, byte-exact CSV
export). CI runs lint, unit, e2e and build against Postgres.

## Documentation

| Document                                                         | Contents                                        |
| ---------------------------------------------------------------- | ----------------------------------------------- |
| [`doc/01-project-context.md`](doc/01-project-context.md)         | Purpose, roles, MVP success criteria            |
| [`doc/02-functional-specs.md`](doc/02-functional-specs.md)       | Requirements, rules, data model, permissions    |
| [`doc/03-architecture.md`](doc/03-architecture.md)               | Architecture, conventions, decisions D-1…D-8    |
| [`doc/04-libraries.md`](doc/04-libraries.md)                     | Library choices and alternatives                |
| [`doc/05-implementation-plan.md`](doc/05-implementation-plan.md) | Milestone plan and status (M0–M6 done)          |
| [`doc/06-roadmap-phase-2.md`](doc/06-roadmap-phase-2.md)         | Phase 2: corrections, hardening, geofencing, …  |
| [`doc/adr/`](doc/adr/)                                           | ADR-001…010 (modular monolith, Prisma, D-1…D-8) |
| [`api/README.md`](api/README.md)                                 | API commands, layout, and rules worth knowing   |

## Known limitations (MVP)

- Buddy punching is not prevented in the MVP (no geofence/biometrics);
  attendance is an honor-system record with a full audit trail. This is
  a documented Phase 2 item.
- One reporting line per employee (direct reports only); dynamic RBAC
  (custom roles) is deferred — `hr` and `super_admin` currently hold
  the same permission set.

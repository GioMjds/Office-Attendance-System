# Manual Steps: Offices Module Refactor

For: coding this refactor by hand, step by step, checking your own work.
Source spec: `spec/SPEC-offices-refactor.md` (approved) · Plan: `tasks/plan.md` · Tasks: `tasks/todo.md`

**Goal:** move the 4 office methods + office schemas from `employees.*` into
`offices/offices.service.ts` + `offices/offices.schema.ts`, mirroring
`departments/` exactly. Zero behavior change: same routes, permissions,
status/error codes. Zero frontend changes.

**How to use this guide:** do the steps in order. After each step, run its
checks before moving on (the tree must build at every step). Commit points
are optional but recommended — if you commit, add files by explicit path
(see the warning in Step 0), never `git add .`.

Files you will touch (7):

| #   | File                                             | Action                               |
| --- | ------------------------------------------------ | ------------------------------------ |
| 1   | `api/src/modules/offices/offices.schema.ts`      | Create (Step 1)                      |
| 2   | `api/src/modules/offices/offices.service.ts`     | Replace stub (Step 2)                |
| 3   | `api/src/modules/offices/offices.controller.ts`  | Repoint to `OfficesService` (Step 3) |
| 4   | `api/src/modules/offices/offices.module.ts`      | Register controller (Step 3)         |
| 5   | `api/src/modules/employees/employees.module.ts`  | Deregister controller (Step 3)       |
| 6   | `api/src/modules/employees/employees.service.ts` | Delete office methods (Step 4)       |
| 7   | `api/src/modules/employees/employees.schema.ts`  | Delete office schemas (Step 4)       |

Do not touch: `api/src/app.module.ts` (already imports `OfficesModule`),
`departments/`, `corrections/`, `attendance/`, `web/`, `prisma/`, tests.

---

## Step 0 — Baseline (before changing anything)

From the repo root, record what is already dirty so you can prove later that
you didn't touch it (right now: `api/src/modules/geofencing/`,
`api/src/app.module.ts`, several `AGENTS.md` files, plus the new `spec/` and
`tasks/` folders from planning):

```powershell
git status --short
```

Then confirm the starting point is green (commands run from `api/`):

```powershell
cd api
bun run lint
bun run build
bun run test
```

- [ ] Baseline results written down (any pre-existing failure is not yours)
- [ ] Dirty-tree snapshot noted for the Step 6 diff audit

---

## Step 1 — Create `offices.schema.ts` (new home for the schemas)

Create `api/src/modules/offices/offices.schema.ts` with exactly this content
(copied verbatim from `employees.schema.ts` — same shapes, same rules):

```ts
import z from "zod";
import { nameSchema } from "../../common/schemas/name.schema.js";
import { nonEmptyPatch } from "../../common/schemas/non-empty-patch.js";
import { uuidSchema } from "../../common/schemas/uuid.schema.js";

function isValidTimezone(value: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isValidTimezone, "Invalid IANA timezone");

export const createOfficeSchema = z.strictObject({
  name: nameSchema,
  timezone: timezoneSchema,
});

export const updateOfficeSchema = createOfficeSchema
  .partial()
  .refine(nonEmptyPatch("Nothing to update"));

export const officeResponseSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  timezone: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type CreateOfficeInput = z.infer<typeof createOfficeSchema>;
export type UpdateOfficeInput = z.infer<typeof updateOfficeSchema>;
```

Notes:

- Nothing imports this file yet — that's fine, the old path still serves traffic.
- `timezoneSchema` stays exported (from its new home), exactly as before.
- `.js` suffixes on relative imports are required (ESM project).

**Check:**

```powershell
cd api
bun run build
bun run lint
```

- [ ] Build + lint pass
- [ ] Optional commit: `git add api/src/modules/offices/offices.schema.ts`

---

## Step 2 — Implement `OfficesService` (replace the empty stub)

Replace the whole content of `api/src/modules/offices/offices.service.ts`
(currently a 4-line empty stub) with this. The method bodies are copied
verbatim from `employees.service.ts`; the only adaptations are the class
injecting `PrismaService` alone and importing schemas from
`./offices.schema.js` (compare with `departments.service.ts`):

```ts
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";
import {
  conflictOr,
  notFound,
  required,
} from "../../common/errors/domain.exception.js";
import {
  paginatedResult,
  resolvePagination,
  type PaginatedResult,
} from "../../common/pagination/pagination.js";
import {
  officeResponseSchema,
  type CreateOfficeInput,
  type UpdateOfficeInput,
} from "./offices.schema.js";

@Injectable()
export class OfficesService {
  constructor(private readonly prisma: PrismaService) {}

  async listOffices(query: {
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<unknown>> {
    const page = resolvePagination(query);
    const total = await this.prisma.db.orm.public.Office.aggregate((a) => ({
      n: a.count(),
    }));
    const rows = await this.prisma.db.orm.public.Office.orderBy((o) =>
      o.name.asc(),
    )
      .limit(page.limit)
      .offset(page.offset)
      .all();

    return paginatedResult(rows.map(mapOffice), total.n, page);
  }

  async getOffice(id: string) {
    return mapOffice(await this.officeOrThrow(id));
  }

  async createOffice(input: CreateOfficeInput) {
    try {
      return mapOffice(
        await this.prisma.db.orm.public.Office.create({
          name: input.name,
          timezone: input.timezone,
        }),
      );
    } catch (err) {
      throw conflictOr(
        err,
        "OFFICE_NAME_TAKEN",
        "An office with this name already exists.",
      );
    }
  }

  async updateOffice(id: string, input: UpdateOfficeInput) {
    await this.officeOrThrow(id);
    const patch: { name?: string; timezone?: string } = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.timezone !== undefined) patch.timezone = input.timezone;
    const updated = await this.prisma.db.orm.public.Office.where({ id }).update(
      patch,
    );

    try {
      return mapOffice(
        required(updated, () =>
          notFound("OFFICE_NOT_FOUND", "Office not found."),
        ),
      );
    } catch (err) {
      throw conflictOr(
        err,
        "OFFICE_NAME_TAKEN",
        "An office with this name already exists.",
      );
    }
  }

  private async officeOrThrow(id: string) {
    const office = await this.prisma.db.orm.public.Office.first({ id });
    if (!office) throw notFound("OFFICE_NOT_FOUND", "Office not found.");
    return office;
  }
}

function mapOffice(row: {
  id: string;
  name: string;
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return officeResponseSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}
```

Deliberately **not** added (keep the move verbatim): no logger, no audit
calls, no scope/actor parameter — the originals had none, and
`DepartmentsService` has none either.

**Check:**

```powershell
cd api
bun run build
bun run lint
```

Then eyeball your copy against the originals in `employees.service.ts`
(methods at the top of the class, `mapOffice` near the bottom): the bodies
should match character-for-character except imports/class/constructor.

- [ ] Build + lint pass
- [ ] Verbatim-diff eyeball done
- [ ] Optional commit: `git add api/src/modules/offices/offices.service.ts`

---

## Step 3 — Rewire: controller + module registration (do all three edits together)

Do 3.1–3.3 before running checks: registering the controller in both modules
(or neither) in a checked intermediate state is the one ordering trap here.

### 3.1 `offices.controller.ts` — point it at `OfficesService`

Replace the import block lines:

```ts
// BEFORE
import { EmployeesService } from "../employees/employees.service.js";
import {
  createOfficeSchema,
  updateOfficeSchema,
  type CreateOfficeInput,
  type UpdateOfficeInput,
} from "../employees/employees.schema.js";
```

```ts
// AFTER
import { OfficesService } from "./offices.service.js";
import {
  createOfficeSchema,
  updateOfficeSchema,
  type CreateOfficeInput,
  type UpdateOfficeInput,
} from "./offices.schema.js";
```

Replace the constructor and the four delegations (decorators, permissions,
and `@HttpCode` values stay exactly as they are):

```ts
// BEFORE
  constructor(private readonly employees: EmployeesService) {}
  // ...
    return this.employees.listOffices(query);
    return this.employees.getOffice(id);
    return this.employees.createOffice(body);
    return this.employees.updateOffice(id, body);
```

```ts
// AFTER
  constructor(private readonly offices: OfficesService) {}
  // ...
    return this.offices.listOffices(query);
    return this.offices.getOffice(id);
    return this.offices.createOffice(body);
    return this.offices.updateOffice(id, body);
```

### 3.2 `offices.module.ts` — register controller + service (mirror `departments.module.ts`)

Replace the whole file (including deleting the explanatory comment — it
describes the old wiring):

```ts
import { Module } from "@nestjs/common";
import { OfficesController } from "./offices.controller.js";
import { OfficesService } from "./offices.service.js";

@Module({
  controllers: [OfficesController],
  providers: [OfficesService],
})
export class OfficesModule {}
```

No `imports` (Prisma is global — never import `PrismaModule` in a feature
module) and no `exports` (`OfficesService` stays private, like
`DepartmentsService`).

### 3.3 `employees.module.ts` — deregister `OfficesController`

Delete the import line and remove it from `controllers`:

```ts
// DELETE this line:
import { OfficesController } from "../offices/offices.controller.js";
```

```ts
// BEFORE
  controllers: [EmployeesController, OfficesController],
// AFTER
  controllers: [EmployeesController],
```

Everything else in the file (`AccessModule`, `AuditModule`, providers,
`exports: [EmployeesService]`) stays untouched. `app.module.ts` needs no
edit — it already imports `OfficesModule`.

**Check:**

```powershell
cd api
bun run build
bun run typecheck
bun run lint
```

(`typecheck` boots the app via `nest start --type-check` — wait for a clean
startup/build message, then stop it with Ctrl+C.)

- [ ] Build + typecheck + lint pass
- [ ] `OfficesController` appears in exactly one module: search the codebase, expect only `offices.module.ts`
- [ ] Optional commit: `git add api/src/modules/offices/offices.controller.ts api/src/modules/offices/offices.module.ts api/src/modules/employees/employees.module.ts`

---

## Step 4 — Delete the office code from `employees.*`

Now nothing references the originals, so they can go. No re-export shim —
delete outright.

### 4.1 `employees.service.ts`

1. In the schema import block (top of file), remove three lines:

```ts
// BEFORE
import {
  employeeResponseSchema,
  officeResponseSchema, // <- delete
  type CreateEmployeeInput,
  type CreateOfficeInput, // <- delete
  type ListEmployeesQuery,
  type UpdateEmployeeInput,
  type UpdateOfficeInput, // <- delete
} from "./employees.schema.js";
```

```ts
// AFTER
import {
  employeeResponseSchema,
  type CreateEmployeeInput,
  type ListEmployeesQuery,
  type UpdateEmployeeInput,
} from "./employees.schema.js";
```

2. Delete the four office methods at the top of the class:
   `listOffices`, `getOffice`, `createOffice`, `updateOffice`
   (they sit between the constructor and `listEmployees`).

3. Delete the `mapOffice` helper function near the bottom of the file
   (just above `mapEmployee`).

**Keep — do not delete:**

- `private async officeOrThrow(...)` inside the class — `createEmployee`
  still calls it to validate the employee's office (404).
- `private async officeOrThrowTx(...)` — `updateEmployee` still calls it (422).
- All shared imports (`conflictOr`, `notFound`, `required`, `paginatedResult`,
  `resolvePagination`, `PaginatedResult`, …) — employee methods still use them.

### 4.2 `employees.schema.ts`

Delete these four blocks (match by content, not line numbers):

1. The `isValidTimezone` function + `timezoneSchema` block (above `createEmployeeSchema`)
2. `createOfficeSchema` and `updateOfficeSchema`
3. `officeResponseSchema` (between `listEmployeesQuerySchema` and `employeeResponseSchema`)
4. The two type lines:

```ts
export type CreateOfficeInput = z.infer<typeof createOfficeSchema>;
export type UpdateOfficeInput = z.infer<typeof updateOfficeSchema>;
```

Leave everything else byte-identical. No import cleanup needed: every
remaining import (`z`, `paginationQuerySchema`, `emailSchema`,
`isoDateSchema`, `nameSchema`, `nonEmptyPatch`, `uuidSchema`, `ROLES`) is
still used by the employee schemas — including the legitimate `officeId`
fields on employee create/update/list schemas. Those stay.

**Check:**

```powershell
cd api
bun run build
bun run typecheck
bun run lint
```

Then prove nothing office-shaped remains in `employees.*` (search
`api/src/modules/employees/`):

- `createOfficeSchema`, `updateOfficeSchema`, `officeResponseSchema`,
  `timezoneSchema`, `CreateOfficeInput`, `UpdateOfficeInput`,
  `listOffices`, `getOffice`, `createOffice`, `updateOffice`, `mapOffice`
  → expect **zero hits**. (`officeOrThrow` / `officeOrThrowTx` / `officeId`
  hits are expected and correct.)

- [ ] Build + typecheck + lint pass
- [ ] Zero-hit grep above; retained `officeOrThrow` helpers confirmed present
- [ ] Optional commit: `git add api/src/modules/employees/employees.service.ts api/src/modules/employees/employees.schema.ts`

---

## Step 5 — Full verification gate (all five must pass before merge)

Run from `api/`. The e2e pair needs the dedicated Neon test database:
create a database whose name ends in `_test` on your Neon project, apply the
schema to it once (e.g. temporarily point `DATABASE_URL` at it and run
`bun run db:init`, then restore your dev `DATABASE_URL`), and point
`TEST_DATABASE_URL` at it. The test helpers truncate all tables and refuse
any database not ending in `_test` — never point them at your dev database.

```powershell
cd api
$env:TEST_DATABASE_URL = "postgresql://<user>:<password>@<neon-host>/<dbname>_test?sslmode=require"

bun run lint
bun run typecheck    # boots the app; Ctrl+C after clean startup
bun run build
bun run test
bun run test:e2e -- test/employees.e2e-spec.ts test/authorization-matrix.e2e-spec.ts
```

What green looks like:

- `employees.e2e-spec.ts` — "offices/departments: readable by employees,
  manageable by HR, unique names" passes (proves routes + permissions +
  unique-name 409s still behave).
- `authorization-matrix.e2e-spec.ts` — the `GET/POST/PATCH /offices` rows pass.
- E2E boot also proves DI wiring: `OfficesController` → `OfficesService`
  resolves, registered exactly once.

- [ ] All five gates pass (no "e2e not run" pass)

---

## Step 6 — Diff audit (prove the blast radius is only the refactor)

From the repo root:

```powershell
git status --short
git diff --stat
```

Expect your changes to be exactly:

```text
api/src/modules/offices/offices.schema.ts      (new)
api/src/modules/offices/offices.service.ts
api/src/modules/offices/offices.controller.ts
api/src/modules/offices/offices.module.ts
api/src/modules/employees/employees.module.ts
api/src/modules/employees/employees.service.ts
api/src/modules/employees/employees.schema.ts
```

(plus the planning artifacts `spec/`, `tasks/` if not yet committed).
Compare against your Step 0 snapshot: the pre-existing WIP (`geofencing/`,
`app.module.ts`, `AGENTS.md` edits) must be unchanged by you, and there must
be zero diffs under `web/`, `prisma/`, `departments/`, `corrections/`,
`attendance/`, or `test/`.

- [ ] Diff limited to the 7 files (and planning docs)
- [ ] No WIP files modified

---

## Definition of done (map to the spec)

- [ ] `OfficesService` in `offices.service.ts` implements the 4 methods +
      `mapOffice` + private `officeOrThrow` (404); schemas/types in
      `offices.schema.ts`
- [ ] `employees.*` free of office methods/schemas/types; its private
      `officeOrThrow` (create) and `officeOrThrowTx` (update) unchanged
- [ ] `OfficesController` injects `OfficesService`, imports from
      `./offices.schema.js`; decorators/permissions/status codes identical
- [ ] `OfficesModule` = controller + provider, no imports/exports;
      `EmployeesModule` has no `OfficesController`; `app.module.ts` unchanged
- [ ] lint + typecheck + build + unit + targeted e2e all pass
- [ ] Diff limited to the 7 files; zero frontend/prisma/other-module changes

Follow-ups explicitly **not** in this refactor: updating the stale notes in
`doc/05-implementation-plan.md` (lines 17 and 155 still say offices live in
`EmployeesModule`), deduping `officeOrThrow` across modules, and P2.4
geofencing itself.

## Troubleshooting

| Symptom                                                                    | Likely cause                                              | Fix                                                                                                              |
| -------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Duplicate route / two `OfficesController` instances                        | Step 3 half-done (registered in both modules)             | Ensure only `offices.module.ts` registers it (Step 3.3)                                                          |
| `Nest can't resolve dependencies of OfficesService (?)` re `PrismaService` | Tried to import `PrismaModule` or provider not registered | `PrismaModule` is `@Global()`; just list `OfficesService` in providers                                           |
| `Cannot find module '...offices.schema.js'`                                | Missing `.js` suffix or wrong relative path               | Match the snippets exactly (`./offices.schema.js`, `../../common/...`)                                           |
| Lint: unused import after Step 4                                           | Leftover import in `employees.*`                          | Remove only the flagged office-only import; shared ones are still used                                           |
| `OFFICE_NOT_FOUND` now 422 (or vice versa)                                 | Mixed up the 404 non-tx vs 422 tx copies                  | Non-tx `officeOrThrow` throws `notFound` (404); tx variant throws `unprocessable` (422) — keep each where it was |
| E2E refuses the database                                                   | Name doesn't end in `_test`                               | Rename/recreate the Neon test database; check `TEST_DATABASE_URL`                                                |
| E2E: relation does not exist                                               | Schema not applied to the `*_test` DB                     | Apply schema via `bun run db:init` against that database first                                                   |

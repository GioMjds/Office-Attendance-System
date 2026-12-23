# Tasks: Offices Module Refactor

Source spec: `spec/SPEC-offices-refactor.md` · Plan: `tasks/plan.md`
All commands run from `api/`. Targeted e2e requires `TEST_DATABASE_URL`
pointing at the dedicated Neon `*_test` database (schema applied via
`bun run db:init`).

## Task 1: Create `offices.schema.ts` with the moved office schemas

**Description:** Create `api/src/modules/offices/offices.schema.ts` as the new
home for the office Zod schemas currently in `employees.schema.ts`
(lines 10-33, 69-75, 93-94): the private `isValidTimezone` helper,
`timezoneSchema`, `createOfficeSchema`, `updateOfficeSchema`,
`officeResponseSchema`, and the `CreateOfficeInput` / `UpdateOfficeInput`
types — copied verbatim, with imports adjusted to the offices folder
(`../../common/...`). Nothing imports the new file yet; the old path stays live.

**Acceptance criteria:**

- [ ] `offices.schema.ts` exports exactly the moved names above, byte-identical shapes/rules
- [ ] No changes to `employees.schema.ts` in this task

**Verification:**

- [ ] Build succeeds: `bun run build`
- [ ] Lint passes: `bun run lint`

**Dependencies:** None

**Files likely touched:**

- `api/src/modules/offices/offices.schema.ts` (new)

**Estimated scope:** Small (1 file)

## Task 2: Implement `OfficesService` with the 4 moved methods

**Description:** Replace the empty stub in `offices.service.ts` with a
Departments-mirroring service: constructor-inject `PrismaService` only;
move `listOffices`, `getOffice`, `createOffice`, `updateOffice` verbatim
from `employees.service.ts` (lines 50-111) plus `mapOffice` (lines 451-463)
and a private `officeOrThrow` (404, lines 113-117). Import schemas/types
from `./offices.schema.js`, pagination helpers as before. No logger, audit,
or scope logic added.

**Acceptance criteria:**

- [ ] All 4 methods + `mapOffice` + private `officeOrThrow` present; error codes unchanged (`OFFICE_NOT_FOUND` 404, `OFFICE_NAME_TAKEN` 409)
- [ ] Service compiles standalone (still unreferenced by the controller)

**Verification:**

- [ ] Build succeeds: `bun run build`
- [ ] Lint passes: `bun run lint`
- [ ] Manual check: diff the moved bodies against the `employees.service.ts` originals — verbatim except imports/class name

**Dependencies:** Task 1

**Files likely touched:**

- `api/src/modules/offices/offices.service.ts`

**Estimated scope:** Small (1 file)

## Checkpoint: Foundation (after Tasks 1-2)

- [ ] `bun run build` and `bun run lint` pass (old employees path still serving `/offices`)
- [ ] Verbatim-move diff reviewed against `employees.*` originals
- [ ] Review with human before proceeding if any wording/behavior delta is found

## Task 3: Repoint controller and rewire module registration

**Description:** In one atomic change (avoids duplicate or missing route
registration): (a) `offices.controller.ts` — inject `OfficesService`,
import office schemas/types from `./offices.schema.js`, delegate all four
handlers; every decorator, permission (`employees:read` / `employees:manage`),
and `@HttpCode` stays identical. (b) `offices.module.ts` — declare
`controllers: [OfficesController]`, `providers: [OfficesService]`, no
imports/exports; delete the stale comment about `EmployeesModule`.
(c) `employees.module.ts` — remove the `OfficesController` import and its
registration; keep `EmployeesController`, `EmployeesService`, `ClockService`
as-is. `app.module.ts` is not touched (already imports `OfficesModule`).

**Acceptance criteria:**

- [ ] `OfficesController` depends only on `OfficesService` + `./offices.schema.js`
- [ ] `OfficesModule` = controller + provider, no imports/exports, no stale comment
- [ ] `EmployeesModule` contains no offices references; `git diff` shows no `app.module.ts` change from this task

**Verification:**

- [ ] Build succeeds: `bun run build`
- [ ] Typecheck passes: `bun run typecheck`
- [ ] Manual check: grep `OfficesController` — registered exactly once (`offices.module.ts`)

**Dependencies:** Task 2

**Files likely touched:**

- `api/src/modules/offices/offices.controller.ts`
- `api/src/modules/offices/offices.module.ts`
- `api/src/modules/employees/employees.module.ts`

**Estimated scope:** Medium (3 files)

## Checkpoint: Rewire (after Task 3)

- [ ] `bun run build` + `bun run typecheck` pass
- [ ] `/offices` routes owned solely by `OfficesModule` (full proof in Task 5 e2e)

## Task 4: Delete office code from `employees.*`

**Description:** Remove the now-dead office code: from `employees.service.ts`
delete `listOffices`/`getOffice`/`createOffice`/`updateOffice`, `mapOffice`,
and the office-only imports (`officeResponseSchema`, `CreateOfficeInput`,
`UpdateOfficeInput`); keep the private `officeOrThrow` (still used by
`createEmployee`) and `officeOrThrowTx` (still used by `updateEmployee`)
unchanged. From `employees.schema.ts` delete `isValidTimezone`,
`timezoneSchema`, `createOfficeSchema`, `updateOfficeSchema`,
`officeResponseSchema`, and the two office input types (no re-export shim);
all remaining employee schemas/imports stay.

**Acceptance criteria:**

- [ ] Grep for `Office|officeOrThrow` in `employees.service.ts` shows only the retained private helpers and their employee call sites; no office schemas/types remain in `employees.schema.ts`
- [ ] Employees behavior untouched (create/update still validate office existence with 404/422 as before)

**Verification:**

- [ ] Build succeeds: `bun run build`
- [ ] Typecheck passes: `bun run typecheck` (catches leftover references/unused imports)
- [ ] Lint passes: `bun run lint`

**Dependencies:** Task 3

**Files likely touched:**

- `api/src/modules/employees/employees.service.ts`
- `api/src/modules/employees/employees.schema.ts`

**Estimated scope:** Small (2 files)

## Task 5: Run the five-gate verification and diff-scope check

**Description:** Run the spec's full merge gate from `api/` and confirm the
diff is limited to the spec's 7 files with zero changes under `web/`,
`prisma/`, other modules, or the user's pre-existing WIP (`geofencing/`,
`app.module.ts`, AGENTS.md edits). Fix-forward only within the 7 files if a
gate fails.

**Acceptance criteria:**

- [ ] All five gates pass: `bun run lint`, `bun run typecheck`, `bun run build`, `bun run test`, targeted e2e
- [ ] Targeted e2e passes against the Neon `*_test` DB: `bun run test:e2e -- test/employees.e2e-spec.ts test/authorization-matrix.e2e-spec.ts` (with `TEST_DATABASE_URL` set)
- [ ] Diff scope = spec's 7 files only; spec success criteria 1-6 all satisfied

**Verification:**

- [ ] `git status` / `git diff --stat` reviewed against the pre-existing dirty tree
- [ ] Manual check: `OfficesService` exported nowhere; no frontend (`web/`) changes

**Dependencies:** Task 4

**Files likely touched:**

- None expected (verification only; fix-ups confined to the 7 spec files)

**Estimated scope:** XS (0 files)

## Checkpoint: Complete (after Task 5)

- [ ] All acceptance criteria in `spec/SPEC-offices-refactor.md` met
- [ ] Human reviews the final diff before merge

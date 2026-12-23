# Implementation Plan: Offices Module Refactor

Status: approved (2026-12-23) — execution is manual, guided by
`tasks/offices-refactor-manual-steps.md`
Source spec: `spec/SPEC-offices-refactor.md` (approved 2026-12-23)

## Overview

Verbatim-move the four office operations and their Zod schemas from
`employees.*` into a Departments-mirroring `offices/` module, rewire DI so
`OfficesController` uses `OfficesService` under `OfficesModule`, delete the
office code from `employees.*`, and pass the five-gate verification
(lint + typecheck + build + unit + targeted e2e on the Neon `*_test`
database). No behavior changes; no frontend changes.

## Architecture Decisions

- Mirror `departments/` exactly: `OfficesModule` declares controller +
  provider only — no imports (Prisma is `@Global()`), no exports
  (`OfficesService` stays private, like `DepartmentsService`).
- Move, don't rewrite: method bodies, error codes (`OFFICE_NOT_FOUND` 404,
  `OFFICE_NAME_TAKEN` 409), and schema shapes are copied verbatim; the only
  new code is constructor injection of `PrismaService` in `OfficesService`.
- Keep every module's private `officeOrThrow` copy: employees (404 non-tx /
  422 tx), departments (404), corrections/punch (422 tx) differ deliberately;
  dedup is deferred per spec.
- Atomic rewire: controller repoint + `OfficesModule` registration +
  `EmployeesModule` deregistration land in one task so the controller is
  never registered twice (or nowhere) in a verified intermediate state.
- `app.module.ts` untouched: it already imports `OfficesModule` (line 56).

## Task List

### Phase 1: Foundation (new offices files, old path still live)

- [ ] Task 1: Create `offices.schema.ts` with the moved office schemas/types
- [ ] Task 2: Implement `OfficesService` with the 4 moved methods

### Checkpoint: Foundation

- [ ] Build + lint pass; verbatim diff review of moved code vs `employees.*` originals

### Phase 2: Rewire

- [ ] Task 3: Repoint `OfficesController`, register in `OfficesModule`, deregister from `EmployeesModule`

### Checkpoint: Rewire

- [ ] Build + typecheck pass; `/offices` routes resolve exactly once (e2e boot in Task 5 proves it)

### Phase 3: Cleanup + Verification

- [ ] Task 4: Delete office code from `employees.service.ts` / `employees.schema.ts`
- [ ] Task 5: Run the five-gate verification and diff-scope check

### Checkpoint: Complete

- [ ] All spec success criteria met; ready for review
- [ ] Human reviews diff before merge

Full task detail (acceptance criteria, verification, files) lives in
`tasks/todo.md`.

## Risks and Mitigations

| Risk                                                                                  | Impact | Mitigation                                                                                                     |
| ------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------- |
| Controller registered in both modules (duplicate `/offices` routes) or neither (404s) | High   | Task 3 does repoint + register + deregister atomically; e2e boot + offices suites verify                       |
| Behavior drift during the move (status/error/schema changes)                          | High   | Verbatim copy; eyeball diff against originals at Checkpoint: Foundation; targeted e2e is the regression proof  |
| Deleting employees' private `officeOrThrow` still used by `createEmployee` (line 161) | Med    | Spec/task explicitly keep it and `officeOrThrowTx` (line 247); grep call sites before deleting office methods  |
| Leftover unused imports after deletion                                                | Low    | Type-aware lint (`bun run lint`) + typecheck catch them                                                        |
| Accidental edits to user WIP (`geofencing/`, `app.module.ts`, AGENTS.md)              | Med    | Diff-scope check in Task 5 limited to the spec's 7 files; `git status` before/after                            |
| Neon test DB mispointed (dev DB truncated)                                            | High   | Existing guardrail refuses non-`_test` names; spec requires dedicated Neon `*_test` DB via `TEST_DATABASE_URL` |

## Open Questions

- None blocking (verification bar resolved in the approved spec).

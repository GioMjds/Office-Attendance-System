# AGENTS.md

Scope: api/src/common/pagination/ - resolvePagination() / paginatedResult() (capped limit) and the paginationQuerySchema edge schema.

## In this codebase

- resolvePagination() parses page and limit query params with sane defaults (page 1, limit 50) and a hard cap (max 100).
- paginatedResult() takes a Prisma `Promise<T>` and returns { data, meta: { page, limit, total, totalPages} }.

## Rules

- Import resolvePagination only when you need to parse page/limit from query strings. Single-module pagination logic stays in the module.
- The capped limit (max 100) prevents runaway queries. Do not raise it without a task owner and a DB-cost justification.
- Always pair paginatedResult() with a where/take/skip chain that uses the parsed pagination values.

## Gotchas

- paginationQuerySchema is an edge-case schema for unusual pagination needs. Prefer the built-in resolvePagination for 95% of cases.
- Do not mix limit from query params with take in the same Prisma query without using paginatedResult(), or you will double-cap the result set.

## Reference

- Global NestJS rules: ../../AGENTS.md.

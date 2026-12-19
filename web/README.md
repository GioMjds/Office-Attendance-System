# OAS Web

Vite + React SPA for the Office Attendance System. Talks to the NestJS API in
[`../api`](../api) under `/api/v1`; see [`../doc`](../doc) for the specs.

## Stack

- Vite 8, React 19, TypeScript (strict)
- TanStack Router (file-based routes in `src/routes/`)
- TanStack Query (server state)
- Tailwind CSS v4 + shadcn/ui (`base-lyra`, Base UI, Phosphor icons)
- react-hook-form + Zod, Luxon
- Vitest + Testing Library

## Run

The API must be running (default `http://localhost:4000`):

```bash
cd ../api
bun run start:dev   # or: bun run start
```

Then, in `web/`:

```bash
bun install
bun run dev        # http://localhost:3000, /api proxied to :4000
```

Seeded demo logins (after `bun run seed` in `api/`): `hr@oas.local`,
`admin@oas.local`, `employee@oas.local` — password `ChangeMe123!`.

## Scripts

| Command                            | What it does                                         |
| ---------------------------------- | ---------------------------------------------------- |
| `bun run dev`                      | Dev server on port 3000                              |
| `bun run build`                    | Production build to `dist/`                          |
| `bun run preview`                  | Serve the production build                           |
| `bun run gen`                      | Regenerate `src/routeTree.gen.ts` from `src/routes/` |
| `bun run lint`                     | ESLint                                               |
| `bun run typecheck`                | `tsc --noEmit`                                       |
| `bun run test`                     | Unit tests (Vitest)                                  |
| `bun run format` / `bun run check` | Prettier write / check                               |

## Auth model

- The access token (Bearer, 15 min) lives **in memory only** (`src/auth/`).
- The refresh token (7 days) is an **httpOnly cookie** set by the API, scoped to
  `/api/v1/auth`; frontend code never sees it. On load the app silently
  refreshes, and any 401 triggers one single-flight refresh + retry
  (`src/api/client.ts`).
- `src/routes/_app.tsx` is the protected pathless layout; `/login` accepts
  `?redirect=` (sanitized to same-origin paths) to return after sign-in.

## Layout

```
src/
  api/          client.ts (fetch wrapper), query.ts, types.ts (mirrored API contract), services/
  auth/         auth-store.ts (framework-agnostic state), use-auth.ts
  components/   field.tsx, table.tsx, badge.tsx, status-badge.tsx, ui/ (shadcn vendored)
  lib/          permissions.ts (mirrors the API role map), format.ts, errors.ts, query-client.ts
  routes/       __root.tsx, login.tsx, _app.tsx (guarded layout), _app/index.tsx (clock),
                _app/attendance.tsx, _app/leave.tsx, _app/approvals.tsx
```

`VITE_API_BASE_URL` (optional) overrides the API origin; leave it unset in dev
to use the Vite proxy.

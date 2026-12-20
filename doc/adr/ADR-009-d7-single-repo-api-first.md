# ADR-009: D-7 — Single repo, API first (frontend recorded)

Status: accepted (M1); frontend framework choice recorded 2026-12-19
(end-of-M4 decision point)

## Context

The MVP is an API-first system: OpenAPI at `/docs` is the contract
any frontend consumes, and the server remains the authority for every
business rule. The plan left the frontend framework undecided until
the end of M4, while allowing the Phase 2 frontend slice to be pulled
forward ("the API is already usable from Swagger").

## Decision

- **Single repo, API first.** `api/` (NestJS) and `web/` (frontend)
  live side by side; no separate frontend repository.
- **Frontend framework (recorded):** Vite + React 19 + TanStack
  Router in `web/`, started 2026-12-19 with the MVP screens
  (auth shell with httpOnly-cookie refresh, self-service and HR
  admin). This pulls the Phase 2.6 thin slice forward as the roadmap
  permits; completing its remaining screens is still Phase 2 work.
- The UI never decides business rules: it renders what the API says,
  maps stable error codes (ADR-006) to friendly messages, and uses
  role-aware navigation while the server stays the authority.

## Alternatives considered

- **Separate frontend repo / monorepo tooling (pnpm workspaces,
  Turborepo):** two deployables at this scale do not repay the
  tooling; revisit if a second client (mobile PWA) appears.
- **Server-rendered UI:** rejected — the API/Swagger contract is the
  deliverable being practiced.

## Consequences

- Any frontend can be rebuilt against OpenAPI without touching the
  API; the typed-client generation planned for the completed Phase
  2.6 slice builds on this contract.
- README documents both apps' setup from the one checkout.

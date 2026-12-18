# ADR-001: Modular monolith

Status: accepted (M1)

## Context

The MVP is one API with several feature modules (auth, access, employees,
offices, departments, schedules, attendance, leave, periods, audit) built
solo against a fixed deadline. The system needs module boundaries worth
testing, without the operational cost of distributing them.

## Decision

One deployable NestJS API, internally split into feature modules under
`api/src/modules/`. Cross-cutting primitives live in `api/src/common/`
(guards, decorators, filters, time, pagination) and may be imported by any
module; `common/` never imports feature modules. Feature modules do not
import each other directly — cross-module effects go through exported
providers (foundations) or in-process domain events (features).

## Consequences

- One process, one database, transactions stay simple and atomic.
- Boundaries are conventions enforced by review (and, from M3, optionally
  by a lint rule), not by the network.
- Splitting a module out later only requires giving it its own process;
  exported providers are the seams.

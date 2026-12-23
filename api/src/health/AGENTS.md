# AGENTS.md

Scope: api/src/health/ - Terminus health endpoints (/health/live and /health/ready). Lives at src/ level, not in modules/, because it is infrastructure, not a feature.

## In this codebase

- GET /health/live � responds immediately without DB check (used by orchestrators for liveness probes).
- GET /health/ready � pings the DB via DatabaseHealthIndicator; fails if the connection cannot be established.

## Rules

- Do not move health endpoints into a feature module. They are registered in src/app.module.ts and wired in src/main.ts; the /health/ready check is the only place the app validates DB connectivity on startup.
- If you add a new health check (e.g. Redis, S3), register it in the DatabaseHealthIndicator options in src/main.ts � not in a module provider.
- Keep /health/live side-effect free. It must respond 200 regardless of any downstream dependency state.

## Gotchas

- Changing the VERSION_NEUTRAL exclusion for health routes in main.ts without updating the controller silently moves the endpoints. Both the exclusion and the handler must change together.
- /health/ready failure does not crash the app; it prevents the app from accepting new requests (readiness gate). Do not treat it as a fatal error in application code.

## Reference

- Global NestJS rules: ../../AGENTS.md.

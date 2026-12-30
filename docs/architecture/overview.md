# Axiom OS — Architecture Overview

Axiom OS is a production-oriented, multi-tenant commerce and financial operations platform built as a **JavaScript (ES Modules) modular monolith**.

## Process Topology

```text
Internet / Client
       │
       ▼
     Nginx (reverse proxy, size limits, headers, TLS termination)
       │
       ▼
  apps/api (Express.js — HTTP only, stateless)
       │
       ├──► PostgreSQL (platform + tenant_<id> schemas — authoritative)
       ├──► Redis Cache (non-authoritative read cache & rate limiting)
       └──► Redis Queue (separate noeviction instance — BullMQ jobs)
                 │
                 ├──◄ apps/scheduler (recurring BullMQ job registration)
                 └──► apps/worker (independent background processors)
```

## Request Lifecycle (Protected API)

1. Request / correlation ID (`X-Request-ID`) and OpenTelemetry context
2. Structured Pino request logging (redacted headers/fields)
3. Security headers (Helmet) & CORS allowlist
4. Rate limiting (IP-based / caller-based)
5. Body parsing (`express.json` with bounded size limit; raw body for future webhooks)
6. Authentication (`authenticate`: Bearer JWT or scoped API key)
7. Tenant resolution & membership verification (`resolveTenant`: registry lookup only)
8. Authorization (`authorize`: role/permission/ownership checks)
9. Zod validation (`validate`: strict allowlists)
10. Controller → Service (business rules + transaction boundary) → Repository (parameterized SQL)
11. Standardized response envelope (`{ success: true, data, request_id }`) or centralized error handler (`{ error: { code, message, details? }, request_id }`)

## Strict Technology Choices

- Runtime: Node.js (>=22), JavaScript ES Modules only (NO TypeScript)
- HTTP: Express.js
- Validation: Zod
- Database: PostgreSQL via `pg` (no ORM; parameterized SQL)
- Cache & Queues: Redis (`ioredis`) & BullMQ on separate Redis instances
- Logging / Metrics / Tracing: Pino → Alloy → Loki; Prometheus → Grafana; OpenTelemetry → Collector → Jaeger
- Frontend: Deferred (`apps/web/README.md` only)

# Axiom OS Backend

Production-oriented, multi-tenant commerce and financial operations platform built as a **JavaScript (ES Modules) modular monolith**.

> **Frontend Status:** Intentionally deferred. See [apps/web/README.md](./apps/web/README.md).
> **Development Status:** Phase 1 — Identity (25 APIs). See [docs/development/progress.md](./docs/development/progress.md).

## Architecture

- **Runtime:** Node.js >=22, Express.js 5, JavaScript ES Modules (no TypeScript)
- **Package Manager:** pnpm 10 workspace
- **Database:** PostgreSQL (`pg`, parameterized SQL, schema-per-tenant + central `platform` schema)
- **Cache & Queues:** Separate Redis instances for cache and BullMQ queues (`noeviction`)
- **Validation & Security:** Zod (`.strict()`), Argon2id (`@node-rs/argon2`), JWT (`jose`), Helmet, CORS allowlist
- **Observability:** Pino, Prometheus (`prom-client`), OpenTelemetry Collector, Jaeger, Grafana Alloy, Loki, Grafana

## Quick Start

```bash
# 1. Install dependencies
pnpm install

# 2. Configure environment
cp .env.example .env

# 3. Start local infrastructure (Postgres, Redis cache/queue, Nginx, API, worker, scheduler)
pnpm infra:up

# 4. Run platform database migrations
pnpm db:migrate:platform

# 5. Run API / worker / scheduler locally
pnpm dev
pnpm dev:worker
pnpm dev:scheduler
```

## Verification Commands

```bash
pnpm lint
pnpm format:check
pnpm test
pnpm test:unit
pnpm test:security
```

## Documentation

- [docs/README.md](./docs/README.md) — Documentation index & reference precedence
- [docs/api/implementation-matrix.md](./docs/api/implementation-matrix.md) — 153-endpoint implementation tracker
- [docs/decisions/unresolved-decisions.md](./docs/decisions/unresolved-decisions.md) — Provisional decisions & blockers
- [docs/database/schema-decisions.md](./docs/database/schema-decisions.md) — Approved database amendments
- [docs/development/phase-reports/](./docs/development/phase-reports/) — Phase completion reports

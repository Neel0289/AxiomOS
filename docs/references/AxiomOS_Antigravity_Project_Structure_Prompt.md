# AXIOM OS — ANTIGRAVITY PROJECT SCAFFOLDING INSTRUCTIONS

> Paste this entire document into Antigravity. This is a **scaffolding task**, not permission to invent or implement 153 API endpoints. Preserve existing user code and files.

## Mission

Create a production-oriented **backend-only** workspace for Axiom OS: a modular-monolith, multi-tenant commerce, inventory, payments and accounting platform. Use the 9 API collections and 7 database-domain groupings in the existing API design. The existing engineering specification and OpenAPI draft are **provisional**; do not treat unresolved contracts as final. Do not add AI services, frontend apps or microservices at this stage.

### Fixed architecture

- Node.js, Express, **TypeScript (recommended organizational choice)**, ESM consistently, pnpm workspace; choose supported stable versions and pin them, avoid mixing CommonJS and ESM.
- PostgreSQL is the authoritative datastore; a central `platform` schema plus one **schema per tenant**, provisioned from verified tenant registry records.
- Nginx reverse proxy; Redis cache and Redis/BullMQ queues isolated by separate Redis instances/configuration; independent API and worker processes.
- No ORM requirement: use `pg` with parameterized SQL and explicit repositories/migrations by default. Any ORM adoption is a separate decision.
- Zod for input/config validation; Pino for logging; OpenTelemetry SDK + Collector and Jaeger; Grafana Alloy + Loki for log aggregation; Prometheus + Grafana for metrics/dashboards.
- Docker Compose for local infrastructure; design for later AWS migration without hardcoding services.
- S3-compatible object storage adapter interface, but do not assume S3 is already provisioned.
- Domain event outbox and inbox stored in PostgreSQL. The payment write and outbox record are committed atomically; enqueueing to Redis is a separate retryable action.
- Keep all financial writes, ledger posting and stock decisions on PostgreSQL, not Redis cache.

## Exact target directory structure

```text
axiom-os/
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── main.ts                      # start HTTP server; graceful shutdown
│   │   │   ├── app.ts                       # configure Express, global middleware and routers
│   │   │   ├── bootstrap/                   # dependency construction and initialization
│   │   │   ├── routes/                      # mount versioned routes and operational routes
│   │   │   │   └── v1.routes.ts
│   │   │   ├── middleware/
│   │   │   │   ├── request-context.middleware.ts
│   │   │   │   ├── authenticate.middleware.ts
│   │   │   │   ├── resolve-tenant.middleware.ts
│   │   │   │   ├── authorize.middleware.ts
│   │   │   │   ├── validate.middleware.ts
│   │   │   │   ├── rate-limit.middleware.ts
│   │   │   │   ├── error-handler.middleware.ts
│   │   │   │   └── not-found.middleware.ts
│   │   │   ├── modules/
│   │   │   │   ├── identity/
│   │   │   │   │   ├── auth/
│   │   │   │   │   ├── users/
│   │   │   │   │   ├── tenants/
│   │   │   │   │   ├── memberships/
│   │   │   │   │   ├── roles-permissions/
│   │   │   │   │   ├── sessions/
│   │   │   │   │   ├── invitations/
│   │   │   │   │   └── api-keys/
│   │   │   │   ├── customers/
│   │   │   │   │   ├── profiles/
│   │   │   │   │   └── addresses/
│   │   │   │   ├── catalog/
│   │   │   │   │   ├── categories/
│   │   │   │   │   ├── products/
│   │   │   │   │   ├── variants/
│   │   │   │   │   ├── prices/
│   │   │   │   │   ├── discounts/
│   │   │   │   │   └── reviews/
│   │   │   │   ├── orders/
│   │   │   │   │   ├── carts/
│   │   │   │   │   ├── checkout/
│   │   │   │   │   ├── orders/
│   │   │   │   │   ├── shipments/
│   │   │   │   │   └── returns/
│   │   │   │   ├── inventory/
│   │   │   │   │   ├── warehouses/
│   │   │   │   │   ├── stock/
│   │   │   │   │   ├── reservations/
│   │   │   │   │   ├── adjustments/
│   │   │   │   │   ├── suppliers/
│   │   │   │   │   ├── purchase-orders/
│   │   │   │   │   └── goods-receipts/
│   │   │   │   ├── payments/
│   │   │   │   │   ├── intents/
│   │   │   │   │   ├── attempts/
│   │   │   │   │   ├── captures/
│   │   │   │   │   ├── refunds/
│   │   │   │   │   ├── disputes/
│   │   │   │   │   ├── settlements/
│   │   │   │   │   └── incoming-webhooks/
│   │   │   │   ├── ledger/
│   │   │   │   │   ├── accounts/
│   │   │   │   │   ├── periods/
│   │   │   │   │   ├── journals/
│   │   │   │   │   ├── expenses/
│   │   │   │   │   ├── budgets/
│   │   │   │   │   ├── banks/
│   │   │   │   │   ├── taxes/
│   │   │   │   │   └── balances/
│   │   │   │   ├── billing/
│   │   │   │   │   ├── invoices/
│   │   │   │   │   ├── supplier-bills/
│   │   │   │   │   ├── credit-notes/
│   │   │   │   │   ├── reconciliation/
│   │   │   │   │   └── documents/
│   │   │   │   └── operations/
│   │   │   │       ├── approvals/
│   │   │   │       ├── audit/
│   │   │   │       ├── events/
│   │   │   │       ├── notifications/
│   │   │   │       ├── outgoing-webhooks/
│   │   │   │       ├── uploads/
│   │   │   │       ├── integrations/
│   │   │   │       └── risk-alerts/
│   │   │   └── health/
│   │   │       ├── live.route.ts
│   │   │       └── ready.route.ts
│   │   ├── test/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── Dockerfile
│   ├── worker/
│   │   ├── src/
│   │   │   ├── main.ts                      # separate worker process
│   │   │   ├── processors/
│   │   │   │   ├── notifications/
│   │   │   │   ├── invoices/
│   │   │   │   ├── payment-events/
│   │   │   │   ├── inventory-reservations/
│   │   │   │   ├── reconciliation/
│   │   │   │   ├── webhook-deliveries/
│   │   │   │   ├── uploads/
│   │   │   │   └── reporting/
│   │   │   └── bootstrap/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── Dockerfile
│   └── scheduler/
│       ├── src/
│       │   ├── main.ts                     # recurring task registration
│       │   └── schedules/                  # cart expiration, reservation expiry, reconciliation
│       ├── package.json
│       ├── tsconfig.json
│       └── Dockerfile
├── packages/
│   ├── config/
│   │   └── src/                            # typed environment/schema validation
│   ├── database/
│   │   ├── src/
│   │   │   ├── pool.ts
│   │   │   ├── transactions.ts
│   │   │   ├── tenant-context.ts            # verified tenant + transaction-local search_path
│   │   │   └── migration-runner.ts
│   │   ├── migrations/
│   │   │   ├── platform/                   # platform schema only
│   │   │   └── tenant/                     # replicated tenant schema template
│   │   └── seeds/                          # safe development fixtures only
│   ├── contracts/
│   │   └── src/                            # shared stable DTO/event/error contracts
│   ├── messaging/
│   │   └── src/
│   │       ├── queues/                     # queues, producers, job IDs and retry policies
│   │       ├── events/                     # domain event contracts and versioning
│   │       ├── outbox/                     # publisher contract + processor
│   │       └── inbox/                      # consumer deduplication contract
│   ├── cache/
│   │   └── src/                            # tenant-scoped cache adapter, keys, invalidation
│   ├── observability/
│   │   └── src/                            # logger, metrics, tracing instrumentation
│   ├── security/
│   │   └── src/                            # password, JWT, signing, audit-safe helpers
│   ├── storage/
│   │   └── src/                            # S3-compatible abstractions and safe object keys
│   └── testing/
│       └── src/                            # test factories and isolated test DB setup
├── infra/
│   ├── docker/
│   │   ├── compose.yaml                    # local API + worker + scheduler + dependencies
│   │   └── compose.observability.yaml
│   ├── nginx/
│   │   └── nginx.conf
│   ├── postgres/
│   │   └── init/                            # initial platform DB/bootstrap only
│   ├── redis/
│   │   ├── cache.conf
│   │   └── queue.conf                       # noeviction; separate Redis instance
│   └── observability/
│       ├── alloy/
│       ├── loki/
│       ├── prometheus/
│       ├── otel-collector/
│       ├── jaeger/
│       └── grafana/
│           ├── provisioning/
│           └── dashboards/
├── tests/
│   ├── integration/
│   ├── e2e/
│   ├── concurrency/
│   ├── reliability/
│   ├── security/
│   └── performance/                         # k6 later; no fabricated results
├── docs/
│   ├── architecture/
│   │   ├── overview.md
│   │   ├── module-boundaries.md
│   │   ├── dependency-rules.md
│   │   └── multi-tenancy.md
│   ├── api/
│   │   ├── README.md
│   │   └── proposed-openapi/               # source draft, not final contract
│   ├── database/
│   │   ├── schema-overview.md
│   │   └── schema-decisions.md
│   ├── decisions/                           # ADR-0001 etc.
│   ├── runbooks/
│   ├── security/
│   └── development/
├── scripts/
│   ├── dev/
│   ├── db/
│   ├── ci/
│   └── ops/
├── .github/
│   ├── workflows/
│   │   ├── ci.yml
│   │   └── security.yml
│   ├── CODEOWNERS                       # only if actual owners are known
│   └── pull_request_template.md
├── .env.example                         # placeholders only, no secrets
├── .editorconfig
├── .gitignore
├── .npmrc
├── package.json
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
├── tsconfig.base.json
├── eslint.config.js
├── prettier.config.js
├── README.md
├── CONTRIBUTING.md
└── SECURITY.md
```

## Standard feature-folder convention

For **implemented** feature folders, prefer this convention; do not fill all empty feature folders with boilerplate files unnecessarily.

```text
modules/orders/shipments/
├── shipment.routes.ts          # REST routing only
├── shipment.controller.ts      # HTTP request/response mapping only
├── shipment.service.ts         # business rules and orchestration
├── shipment.repository.ts      # parameterized SQL; tenant-scoped
├── shipment.schema.ts          # Zod request validation
├── shipment.dto.ts             # public request/response representations
├── shipment.types.ts           # private domain types, if needed
├── shipment.errors.ts          # domain-specific errors, if needed
└── shipment.test.ts            # unit tests
```

Do **not** include standalone repositories that reach into a different module's private tables; use a public module interface or explicit, documented cross-module transaction orchestration. Avoid circular imports. Keep platform-level identity operations distinct from tenant-scoped commerce operations.

## Confirmed database amendments — mandatory

Apply these to proposed migration schemas and API validation documentation, with a safe existing-row migration strategy:

- `shipments.carrier`: `TEXT NOT NULL`; require nonblank carrier at create-shipment time. `tracking_number` remains optional at initial creation.
- `returns.reason`: `TEXT NOT NULL`, nonblank on create-return.
- `carts.created_at`: add `TIMESTAMPTZ NOT NULL`, server generated; no client overrides.
- `carts.last_activity_at`: add `TIMESTAMPTZ NOT NULL`, server maintained after qualifying cart mutations.
- Retain `carts.expires_at`; derive/update from the configured activity expiration policy. Do not treat cart expiration as stock reservation expiration.
- `products.product_type`: add `TEXT NOT NULL CHECK (product_type IN ('physical','digital'))`.
- Checkout service requires shipping address when an order contains a physical item needing delivery, including mixed digital/physical carts. Digital-only orders need no shipping address. Physical address snapshot is a **proposed addition requiring approval** if absent in the schema.
- `warehouses.address`: `TEXT NOT NULL`, nonblank.

Do not make inventory stock changes for digital-only products. Do not fake tracking IDs. Do not automatically infer that a pickup order requires shipping.

## Strict architectural boundaries

1. **API app:** receives HTTP requests; no background job processing inside its Express request handlers beyond reliably accepting a job/event. API → route → middleware → controller → service → repository.
2. **Workers:** independent BullMQ consumers (notifications, invoices, outbox event delivery, reservation expiry, reconciliation, uploads and reports). Workers call application/domain services; they must not invoke HTTP controllers.
3. **Scheduler:** registers recurring processing using BullMQ-supported scheduling mechanisms, with duplicate-safe registration and safe multi-instance behavior. Do not create a second competing cron system.
4. **Platform vs tenant schema:** use verified membership + registry lookup, use a database transaction and transaction-local tenant schema context. Never interpolate untrusted schema names or let a pooled connection retain a tenant `search_path`.
5. **Financial reliability:** idempotency records and unique constraints; signed payment webhooks; audit logs; balanced, immutable posted journal entries; prevent over-refunds and duplicate charges; use explicit DB transactions for concurrency. Never claim atomic PostgreSQL+Redis writes.
6. **Event delivery:** outbox event saved transactionally with business change; retry publishing; inbox deduplicates consumers with unique event identity and atomic business updates.
7. **Observability:** Pino → Alloy → Loki; metrics exporter → Prometheus; OpenTelemetry → Collector → Jaeger; Grafana dashboards. Correlation IDs and tracing across HTTP, queues and workers; redact sensitive payloads. Telemetry outage must not reverse financial transactions.
8. **Storage:** tenant-scoped object keys, validate content type and size, store only references in PostgreSQL, never secrets in repository.
9. **Testing:** unit alongside features; integration/E2E/security/concurrency/reliability organized at root. Cover tenant isolation, last-unit stock purchase, concurrent refund, outbox duplication, provider timeout and ledger balancing.
10. **API source of truth:** the proposed 153-API inventory has nine collections (Identity, Customers, Catalog, Orders, Inventory, Payments, Ledger, Billing, Operations). Route naming should follow its `/api/v1/` convention. Do not invent new database entities, permission codes, enum values or providers as though already approved.

## Specific scaffolding instructions

- First inspect the existing repository and identify existing files and packages. **Do not overwrite or delete existing code without asking**. If the repo already has a working application, incrementally reorganize instead of duplicating it.
- Create the folder structure, package manifests, tsconfig references, lint/format config, `pnpm-workspace.yaml`, clean `.env.example`, README and local Docker Compose configuration.
- Keep the initial implementation minimal but runnable: Express `GET /health/live`, `GET /health/ready`, global error handler, Zod config parsing, Pino logging and graceful process shutdown; a minimal BullMQ worker/bootstrap with sample non-financial job only if dependencies are available. No fake implementations of product/payment APIs.
- `README.md` should document prerequisites, local setup, environment variables, `pnpm install`, Docker Compose startup, migrations, `pnpm dev`, `pnpm test`, `pnpm lint`, `pnpm typecheck` and shutdown.
- Create meaningful workspace scripts in root `package.json`; scripts must refer to real files, runnable tooling, and correct package names. Use `workspace:*` for local dependency declarations.
- Make `pnpm -r typecheck`, lint and test runnable, with meaningful smoke tests. Do not claim passing commands unless actually executed.
- Database migrations should be versioned, transactional where possible, and separated into `platform` and tenant template tracks. Do not blindly run SQL against every tenant when the tenant registry/permissions are unavailable.
- Nginx should reverse proxy to API, but do not expose PostgreSQL, Redis, private metrics or worker ports publicly.
- Use health liveness independent of database; readiness may check required dependencies with bounded timeouts and sanitized responses.
- Keep all `Dockerfile`s and Compose configs consistent with ESM/TypeScript builds and package workspace paths.
- Generate `docs/architecture/module-boundaries.md` with each table's actual owner and highlight any unresolved cross-module references.
- Include in `docs/database/schema-decisions.md` the seven approved amendment bullet points above and migration considerations.
- Do not scaffold frontend, Kubernetes, Terraform, microservice gateway, message bus beyond our chosen stack, or an AI service now.
- Provide a final exact tree of actual created files, a summary of setup commands, the commands really executed and their success/failure, and a list of blocked decisions. Do not falsely claim missing API endpoints are complete.

## Standard delivery order

1. Inspect current repository and existing API/design docs.
2. Create root workspace and configs.
3. Create `apps/api`, `apps/worker` and `apps/scheduler`.
4. Create shared packages and tenant-safe DB boundaries.
5. Add Docker/Nginx/Redis and observability configuration.
6. Add tests, documentation, CI skeleton and `.env.example`.
7. Install/check dependencies when available and execute typecheck, lint, tests and health smoke check.
8. Report actual completed files and all unresolved decisions.

## Quality bar

Produce an organized, functioning, professional scaffold. Prefer **few meaningful files over hundreds of empty boilerplate files**. Use clearly marked placeholders where business contracts have not been approved. Ensure one-way dependency flow, good error handling, testable services and documented ownership boundaries.

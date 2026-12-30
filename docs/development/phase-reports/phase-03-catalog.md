# AXIOM OS — PHASE COMPLETION REPORT

Phase: 3
Module: Catalog
Planned API count: 15 (AX-034 through AX-048)

## 1. IMPLEMENTATION SUMMARY

- Added tenant-schema migration `packages/database/migrations/tenant/0003_catalog.sql` creating all 6 Catalog tables (`categories`, `products`, `product_variants`, `product_prices`, `discounts`, `reviews`) including the **mandatory approved amendment** `products.product_type TEXT NOT NULL CHECK (product_type IN ('physical', 'digital'))`.
- Implemented all **15 Catalog APIs (AX-034–AX-048)** under `apps/api/src/modules/catalog/` following strict `routes → controller → service → repository` layering, DTO allowlists, and Zod `.strict()` schemas:
  - `categories/` (AX-034 public list, AX-035 create, AX-036 update)
  - `products/` (AX-037 public searchable/filtered list, AX-038 create with mandatory `product_type`, AX-039 public detail with effective pricing & price history, AX-040 update metadata/`product_type`, AX-041 add variant + initial price history, AX-042 update variant with row lock, AX-043 schedule price change with row lock)
  - `reviews/` (AX-044 public list, AX-045 submit review with customer/product tenant validation)
  - `discounts/` (AX-046 create, AX-047 list, AX-048 update)
- Added `createResolvePublicTenantMiddleware` for public storefront reads strictly validating an **active** tenant in `platform.tenants` without exposing `schema_name`.
- Implemented O(1) versioned tenant-scoped Redis cache-aside (`catalog.cache.js`) with post-commit invalidation and graceful fallback to PostgreSQL on Redis failure.
- Added exact decimal money validation (`decimalMoneySchema`, `formatDecimalMoney`) and ISO-4217 `currencyCodeSchema` to `@axiom/contracts` (zero JS binary floating-point math for prices or discounts).

## 2. API STATUS

- Planned APIs: **15** (Catalog: AX-034–AX-048)
- Implemented APIs: **15**
- Tested APIs (HTTP + schema-isolated mock DB): **15**
- Live PostgreSQL / Redis integration tested: **0** (pending `TEST_DATABASE_URL` / Docker daemon)
- Hard-blocked APIs: **0** (provisional decisions `DEC-001`, `DEC-015`, `DEC-024` open for production approval)
- Not implemented APIs (Phase 3): **0**

## 3. DATABASE

- New migration: `packages/database/migrations/tenant/0003_catalog.sql`
- Tables affected (tenant schema):
  - `categories` (self-FK `ON DELETE SET NULL`, unique `lower(slug)`, format check)
  - `products` (**approved `product_type CHECK (product_type IN ('physical', 'digital'))`**, unique `upper(sku)`, search index on `lower(name)`, composite index `(product_type, status)`)
  - `product_variants` (FK `ON DELETE RESTRICT`, unique `upper(sku)`, `price NUMERIC(18,2) >= 0`, ISO-4217 `currency`, `attributes` JSONB object check)
  - `product_prices` (FK `ON DELETE RESTRICT`, `amount NUMERIC(18,2) >= 0`, `UNIQUE (variant_id, effective_from)`, DESC index on `(variant_id, effective_from)`)
  - `discounts` (unique `upper(code)`, `type IN ('fixed', 'percentage')`, `value > 0`, percentage `<= 100`, `ends_at > starts_at`)
  - `reviews` (FKs to `customers` and `products` with `ON DELETE RESTRICT`, `rating` 1..5, provisional `UNIQUE (customer_id, product_id)`)

## 4. SECURITY

- Public read routes (`AX-034`, `AX-037`, `AX-039`, `AX-044`) enforce `resolvePublicTenant` (`status = 'active'` registry check; suspended/unknown tenants return `404`).
- Write and discount management routes require Bearer JWT or tenant-scoped API key + active membership + provisional permission codes (`catalog.write`, `discounts.read`, `discounts.write`, `reviews.write`).
- Tenant isolation: All SQL runs inside `withTenantTransaction` (`SET LOCAL search_path`).
- Concurrency: Variant updates and scheduled price changes lock the variant row (`SELECT ... FOR UPDATE`), prevent duplicate `(variant_id, effective_from)` (`409 PRICE_CONFLICT`), and never overwrite the active listed price with a future-scheduled price.
- Validation: Zod `.strict()` rejects invalid `product_type`, float/negative prices, percentage discounts > 100.00, inverted discount windows, ratings outside 1..5, and unknown fields.

## 5. BACKGROUND PROCESSING

- Workers added: None required for Phase 3.
- Queues added: None.
- Events added: PII-safe `auditRecorder` events (`category.*`, `product.*`, `product_variant.*`, `product_price.scheduled`, `discount.*`, `review.created`).

## 6. OBSERVABILITY

- Logs: Structured Pino request logs + audit events.
- Metrics: Existing HTTP count/duration metrics.
- Traces: Inherits request ID and optional OTel instrumentation.
- Alerts: None added in Phase 3.

## 7. TEST RESULTS

- Tests executed: **21** (`node --test`)
- Tests passed: **21** (19 Phase 1–2 regressions + 2 new Phase 3 suites)
  - `apps/api/test/catalog.api.test.js`: Migration SQL verification (all 6 tables + `product_type` CHECK) + end-to-end HTTP tests for all 15 APIs (`AX-034`–`AX-048`), suspended tenant `404`, `product_type` filtering/validation, exact decimal string prices, future scheduled price preserving current price, duplicate `effective_from` `409 PRICE_CONFLICT`, O(1) cache-aside invalidation, Redis-failure graceful degradation, discount rules, and duplicate review `409`.
- Tests failed: **0**
- Linting: `pnpm lint` passed (0 errors, 0 warnings)
- Tests not executed: Live PostgreSQL & Redis integration tests (Docker Desktop daemon not running; no `TEST_DATABASE_URL` supplied).

## 8. ISSUES

- `DEC-024` added in `docs/decisions/unresolved-decisions.md`: public catalog tenant resolution via `X-Tenant-ID`, provisional `products.status` enum, provisional `UNIQUE (customer_id, product_id)` review constraint, and deferred digital-entitlement tables (`DEC-015`).

## 9. CONFIGURATION

- Current: Reuses existing `REDIS_CACHE_URL`, `REDIS_CACHE_KEY_PREFIX`, and `REDIS_CACHE_DEFAULT_TTL_SECONDS`.
- Pending: Same as Phases 1–2 (`TEST_DATABASE_URL` for live PostgreSQL tests).

## 10. NEXT PHASE

- Name: **Phase 4 — Orders**
- Planned number of APIs: **15** (AX-049 through AX-063)
- Required dependencies: Tenant schema provisioning (Phase 1), `customers` & `customer_addresses` (Phase 2), `products` (`product_type`), `product_variants`, `product_prices`, `discounts` (Phase 3), and inventory-module interface boundary for checkout (full Inventory API collection belongs to Phase 5).

APPROVAL REQUIRED:
Phase 3 — Catalog is complete. May I begin Phase 4 — Orders (15 APIs)?

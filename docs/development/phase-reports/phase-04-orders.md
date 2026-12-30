# AXIOM OS — PHASE COMPLETION REPORT

Phase: 4
Module: Orders
Planned API count: 15 (AX-049 through AX-063)

## 1. IMPLEMENTATION SUMMARY

- Added tenant-schema migration `packages/database/migrations/tenant/0004_orders.sql` defining all 8 Orders tables (`carts`, `cart_items`, `orders`, `order_items`, `shipments`, `shipment_items`, `returns`, `return_items`) with all **mandatory approved amendments**:
  - `carts.created_at TIMESTAMPTZ NOT NULL` (server-generated)
  - `carts.last_activity_at TIMESTAMPTZ NOT NULL` (server-maintained on qualifying cart mutations)
  - `carts.expires_at TIMESTAMPTZ` (retained; derived from configurable `CART_EXPIRY_TTL_SECONDS`, default provisional 86400s — `DEC-016`)
  - `shipments.carrier TEXT NOT NULL` (nonblank check; `tracking_number` optional at creation)
  - `returns.reason TEXT NOT NULL` (nonblank check)
- Implemented all **15 Orders APIs (AX-049–AX-063)** under `apps/api/src/modules/orders/`:
  - `carts/` (AX-049 create, AX-050 get, AX-051 add item, AX-052 update qty, AX-053 remove item, AX-054 checkout)
  - `orders/` (AX-055 list, AX-056 get with items & shipments, AX-057 cancel)
  - `shipments/` (AX-058 create with carrier & shipped-qty guard, AX-059 update tracking/state transitions, AX-060 list)
  - `returns/` (AX-061 open with reason/ownership/qty guards, AX-062 get, AX-063 approve/reject decision)
- Added exact BigInt minor-unit monetary helpers (`toMinorUnits`, `fromMinorUnits`) to `@axiom/contracts` — checkout recomputes authoritative prices & discounts from PostgreSQL with **zero binary float drift**.
- Implemented explicit `inventoryPort` boundary: digital-only orders check out completely without shipping address or stock reservation; physical/mixed orders require a customer-owned `shipping_address_id` and explicitly return `503 INVENTORY_RESERVATION_UNAVAILABLE` until Phase 5 wires real PostgreSQL stock reservations (no fabricated checkout success!).
- Added `J04` cart expiration background job (`apps/worker/src/processors/orders.processor.js`, `apps/scheduler/src/schedules/cart-expiry.schedule.js`, `orders-tasks` queue).

## 2. API STATUS

- Planned APIs: **15** (Orders: AX-049–AX-063)
- Implemented APIs: **15**
- Tested APIs (HTTP + schema-isolated mock DB): **15** (AX-054 tested end-to-end for digital-only checkout, missing shipping address `422`, and physical inventory-boundary `503`)
- Partially dependency-blocked: **AX-054** physical/mixed checkout awaits Phase 5 real `inventoryPort` adapter (`stock_reservations` locking)
- Live PostgreSQL / Redis integration tested: **0** (pending `TEST_DATABASE_URL` / Docker daemon)
- Not implemented APIs (Phase 4): **0**

## 3. DATABASE

- New migration: `packages/database/migrations/tenant/0004_orders.sql`
- Tables affected (tenant schema): `carts`, `cart_items`, `orders`, `order_items`, `shipments`, `shipment_items`, `returns`, `return_items`
- Key constraints: approved `carts.created_at`/`last_activity_at` NOT NULL, `shipments.carrier` nonblank, `returns.reason` nonblank, positive quantities, non-negative prices/totals, ISO-4217 currency check, `UNIQUE (cart_id, variant_id)`, `ON DELETE RESTRICT` on historical order/shipment/return lines, partial expiry index on active carts.

## 4. SECURITY

- All 15 routes require Bearer JWT or scoped API key + active tenant membership + provisional permissions.
- Client overrides for server-managed cart timestamps (`created_at`, `last_activity_at`, `expires_at`) rejected by Zod `.strict()`.
- Checkout ignores tampered `unit_price_snapshot` values and reloads authoritative prices from PostgreSQL.
- Shipping address ownership verified against `customer_id`; return creation enforces `order.customer_id === body.customer_id` (`403` on mismatch).
- Shipment & return quantities aggregated inside `FOR UPDATE` transactions preventing overshipping/over-returning.

## 5. BACKGROUND PROCESSING

- Workers added: `apps/worker/src/processors/orders.processor.js` (`orders.carts.expire` — `J04`)
- Scheduler added: `apps/scheduler/src/schedules/cart-expiry.schedule.js` (BullMQ `upsertJobScheduler`, configurable `CART_EXPIRY_CRON`)
- Queues added: `orders-tasks`

## 6. OBSERVABILITY

- Structured Pino logs + PII-safe `auditRecorder` events (`cart.created`, `order.placed`, `order.cancelled`, `shipment.created`, `shipment.updated`, `return.requested`, `return.approved`, `return.rejected`).
- Existing Prometheus HTTP metrics and correlation IDs apply automatically.

## 7. TEST RESULTS

- Tests executed: **24** (`node --test`)
- Tests passed: **24** (21 Phase 1–3 regressions + 3 new Phase 4 suites)
  - BigInt minor-unit exact arithmetic (`0.10 + 0.20 = 0.30`, `499.99 * 3 = 1499.97`)
  - `0004_orders.sql` migration assertions (all 8 tables + approved amendments)
  - Full HTTP workflow across all 15 APIs (`AX-049`–`AX-063`), tampered price-snapshot defense, digital checkout without shipping address, physical checkout `422 SHIPPING_ADDRESS_REQUIRED` & `503 INVENTORY_RESERVATION_UNAVAILABLE`, blank carrier/reason `400`, overship/over-return `422`, illegal shipment transition `409`, return customer ownership `403`, single-decision return `409`, order cancel `200`/`409`.
- Tests failed: **0**
- Linting: `pnpm lint` passed (0 errors, 0 warnings)
- Tests not executed: Live PostgreSQL/Redis integration tests (Docker Desktop daemon not running; no `TEST_DATABASE_URL`).

## 8. ISSUES

- `AX-054` physical/mixed checkout intentionally blocked with `503 INVENTORY_RESERVATION_UNAVAILABLE` until Phase 5 implements real transactional `stock_reservations`.
- `DEC-025` added in `docs/decisions/unresolved-decisions.md` alongside existing `DEC-013` (guest cart auth), `DEC-014` (shipping address snapshot), and `DEC-016` (cart TTL policy).

## 9. CONFIGURATION

- Added to `@axiom/config`: `CART_EXPIRY_TTL_SECONDS` (default provisional `86400`), `CART_EXPIRY_CRON` (default `*/30 * * * *`).
- Pending: Same as Phases 1–3 (`TEST_DATABASE_URL` for live PostgreSQL verification).

## 10. NEXT PHASE

- Name: **Phase 5 — Inventory**
- Planned number of APIs: **16** (AX-064 through AX-079)
- Required dependencies: Tenant schema provisioning (Phase 1), `product_variants` (Phase 3), `orders`/`order_items` (Phase 4), tenant migration for all 10 Module 03 tables (with approved `warehouses.address TEXT NOT NULL` amendment), plus wiring real `inventoryPort` to unblock physical/mixed checkout (`AX-054`).

APPROVAL REQUIRED:
Phase 4 — Orders is complete to the extent supported by its dependencies. May I begin Phase 5 — Inventory (16 APIs)?

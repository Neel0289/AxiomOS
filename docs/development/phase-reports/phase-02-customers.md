# AXIOM OS — PHASE COMPLETION REPORT

Phase: 2
Module: Customers
Planned API count: 8 (AX-026 through AX-033)

## 1. IMPLEMENTATION SUMMARY

- Added tenant-schema migration `packages/database/migrations/tenant/0002_customers.sql` defining Module 02 `customers` and `customer_addresses` tables with case-insensitive email uniqueness, nonblank checks, ISO-3166-1 alpha-2 `country_code` check, provisional status enum check, and `ON DELETE RESTRICT` FK.
- Implemented all **8 Customers APIs (AX-026–AX-033)** under `apps/api/src/modules/customers/` following strict `routes → controller → service → repository` layering, DTO allowlists, and Zod `.strict()` schemas:
  - `profiles/` (AX-026 list with cursor pagination & `status`/`q` filters, AX-027 create, AX-028 get, AX-029 patch)
  - `addresses/` (AX-030 list, AX-031 create, AX-032 patch, AX-033 delete with order-reference safety check)
- Mounted `/api/v1/customers` router in `apps/api/src/app.js` and wired dependencies + PII-safe `auditRecorder` port in `apps/api/src/bootstrap/index.js`.
- Added provisional permission codes (`customers.read`, `customers.write`, `customer_addresses.read`, `customer_addresses.write`), `CUSTOMER_STATUSES`, and `ErrorCodes.ADDRESS_IN_USE` to `@axiom/contracts`.

## 2. API STATUS

- Planned APIs: **8** (Customers: AX-026–AX-033)
- Implemented APIs: **8**
- Tested APIs (HTTP + schema-isolated mock DB): **8**
- Live PostgreSQL integration tested: **0** (pending `TEST_DATABASE_URL` / Docker daemon)
- Hard-blocked APIs: **0** (provisional decisions `DEC-001`, `DEC-014`, `DEC-023` remain open for production approval)
- Not implemented APIs (Phase 2): **0**

## 3. DATABASE

- New migration:
  - `packages/database/migrations/tenant/0002_customers.sql`
- Tables affected (tenant schema):
  - `customers` (`id`, `email`, `first_name`, `last_name`, `phone`, `status`)
  - `customer_addresses` (`id`, `customer_id`, `line1`, `city`, `state`, `postal_code`, `country_code`)
- Constraints implemented:
  - `uq_customers_email_lower` functional unique index on `lower(email)`
  - `chk_customers_email_nonblank`, `chk_customers_first_name_nonblank`, `chk_customers_status` (`active`, `inactive`, `blocked` — provisional)
  - `customer_addresses.customer_id → customers(id) ON DELETE RESTRICT`
  - `chk_customer_addresses_line1_nonblank`, `chk_customer_addresses_city_nonblank`, `chk_customer_addresses_country_code` (`^[A-Z]{2}$`)
  - Indexes on `customers(status)` and `customer_addresses(customer_id)`
- Note: Safe address deletion (`AX-033`) dynamically checks `to_regclass(format('%I.orders', current_schema()))` so it refuses deleting an order-referenced address (`409 ADDRESS_IN_USE`) without prematurely creating Phase 4's `orders` table.

## 4. SECURITY

- Authentication: All 8 routes require verified Bearer JWT or tenant-scoped API key.
- Authorization: Verified active tenant membership (`resolveTenant`) + provisional permissions (`customers.read`, `customers.write`, `customer_addresses.read`, `customer_addresses.write`).
- Tenant isolation: Every SQL query runs inside `withTenantTransaction` (`SET LOCAL search_path TO "tenant_...", platform, pg_catalog`). Cross-tenant lookups return `403` (foreign tenant without membership) or `404` (UUID absent from caller's own schema).
- IDOR prevention: Address read/update/delete queries strictly enforce `WHERE id = $1 AND customer_id = $2`.
- PII protection & audit: Structured audit records emitted via `auditRecorder` port (`customer.created`, `customer.updated`, `customer_address.created`, `customer_address.updated`, `customer_address.deleted`) containing IDs only — never raw email, phone, or street address lines.
- Validation: Zod `.strict()` rejects `_documentation_pending`, unknown fields, invalid emails/phones, non-ISO-2 country codes, and empty PATCH payloads.

## 5. BACKGROUND PROCESSING

- Workers added: None required for Phase 2 CRUD endpoints.
- Queues added: None.
- Events added: PII-safe audit events emitted via `auditRecorder` port (ready to persist into Module 07 `audit_logs` in Phase 9).

## 6. OBSERVABILITY

- Logs: Structured Pino request logs + `audit: true` action records without PII payloads.
- Metrics: Covered automatically by existing `axiom_http_requests_total` and `axiom_http_request_duration_seconds` histograms.
- Traces: Inherits Phase 1 correlation ID (`X-Request-ID`) and optional OTel instrumentation.
- Alerts: No Phase 2-specific alerts added yet.

## 7. TEST RESULTS

- Tests executed: **19** (`node --test`)
- Tests passed: **19** (17 Phase 1 regression tests + 2 new Phase 2 test suites)
  - `apps/api/test/customers.api.test.js`: Migration SQL assertions + end-to-end HTTP tests for all 8 APIs (`AX-026`–`AX-033`), cursor pagination, `status`/`q` filtering, case-insensitive duplicate email `409`, phone/country/placeholder validation `400`, API-key read-only scope `403`, cross-tenant `403`/`404`, IDOR `404`, order-referenced address deletion refusal `409 ADDRESS_IN_USE`, and PII-free audit event verification.
  - `apps/api/test/identity.api.test.js`: Updated mock DDL matcher for `0002_customers.sql` during tenant provisioning; all 25 Identity APIs + health/metrics pass.
- Tests failed: **0**
- Linting: `pnpm lint` passed (0 errors, 0 warnings)
- Formatting: Changed files formatted with Prettier. (Note: Existing repo checkout had CRLF line endings from Git on Windows, causing `pnpm format:check` to flag unchanged files.)
- Tests not executed: Live PostgreSQL migration/integration tests (Docker Desktop daemon not running; no `TEST_DATABASE_URL` supplied).

## 8. ISSUES

- `DEC-023` added in `docs/decisions/unresolved-decisions.md`: handbook `customers` table has no `user_id` column linking storefront customer logins to customer profiles; production customer self-service auth mapping and final status enum require approval.
- Immutable order shipping address snapshot remains tracked under `DEC-014` for Phase 4.

## 9. CONFIGURATION

- Current configuration: No new environment variables required for Phase 2.
- Pending configuration: Same as Phase 1 (`TEST_DATABASE_URL` for live PostgreSQL integration verification).

## 10. NEXT PHASE

- Name: **Phase 3 — Catalog**
- Planned number of APIs: **15** (AX-034 through AX-048)
- Required dependencies: Tenant schema provisioning (Phase 1), `customers` table for product reviews FK (Phase 2), tenant migration for `categories`, `products` (with approved `product_type CHECK (product_type IN ('physical', 'digital'))` amendment), `product_variants`, `product_prices`, `discounts`, and `reviews` (Module 02).

APPROVAL REQUIRED:
Phase 2 — Customers is complete. May I begin Phase 3 — Catalog (15 APIs)?

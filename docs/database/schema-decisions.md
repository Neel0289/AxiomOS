# Axiom OS — Database Schema Decisions & Approved Amendments

## Architecture

- PostgreSQL is the authoritative datastore for all identity, commerce, inventory, payment, accounting, billing, and operational data.
- **Schema-per-tenant isolation**:
  - `platform` schema holds the central registry and identity tables (9 tables — Module 01).
  - Each provisioned business tenant receives an isolated PostgreSQL schema (`tenant_<slug_safe>`, stored and resolved strictly from `platform.tenants.schema_name`).
  - All tenant-scoped queries run inside a database transaction with `SET LOCAL search_path TO <validated_ident>, platform, pg_catalog`.
- Separate migration tracks:
  - `packages/database/migrations/platform/` — platform schema only
  - `packages/database/migrations/tenant/` — replicated per tenant schema

## Mandatory Approved Amendments (Modules 02–03)

These amendments are already approved and must be applied when their owning phase migrations are created (without fabricating backfill values for existing rows):

1. **`shipments.carrier`**: `TEXT NOT NULL` — non-empty carrier required on shipment creation. `tracking_number` remains optional at initial creation.
2. **`returns.reason`**: `TEXT NOT NULL` — non-empty reason required when requesting a return.
3. **`carts.created_at`**: `TIMESTAMPTZ NOT NULL` — server-generated on insert; no client overrides.
4. **`carts.last_activity_at`**: `TIMESTAMPTZ NOT NULL` — server-maintained on qualifying cart mutations; no client overrides.
5. **`carts.expires_at`**: Retained; derived from `last_activity_at` and configured cart expiration policy (exact policy value remains provisional — see DEC-016).
6. **`products.product_type`**: `TEXT NOT NULL CHECK (product_type IN ('physical', 'digital'))` — distinguishes physical vs digital products; digital-only orders do not require shipping addresses or physical inventory reservations by default; mixed orders requiring physical delivery require a shipping address.
7. **`warehouses.address`**: `TEXT NOT NULL` — non-empty address required when creating a warehouse.

## Backfill Policy

- Do **not** invent placeholder values for pre-existing rows solely to satisfy new `NOT NULL` constraints.
- On existing databases, migrations must check for NULL/blank values before tightening constraints and document required operator backfills.
- Fresh tenant schemas include the approved constraints from initial creation.

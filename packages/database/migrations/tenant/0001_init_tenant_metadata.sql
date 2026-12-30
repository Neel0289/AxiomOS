-- Axiom OS — Tenant Schema Baseline Metadata (Phase 1)
-- Tenant-owned commerce/inventory/payments/ledger/billing/operations tables
-- will be added in their respective owning phases (Phases 2-9).

CREATE TABLE IF NOT EXISTS tenant_metadata (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

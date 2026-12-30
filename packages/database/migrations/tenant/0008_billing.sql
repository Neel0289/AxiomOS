-- Axiom OS — Module 06 (Invoicing & Reconciliation): 10 tables
-- Source: AxiomOS_Database_Design_Handbook_Modules_01-07.pdf (pages 43-49)
-- Cross-domain FKs normalized with ON DELETE RESTRICT to protect financial history.
-- Reconciliation bank-deposit-to-settlement grouping model tracked in DEC-020.

-- 01 / invoices
CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  order_id UUID REFERENCES orders(id) ON DELETE RESTRICT,
  invoice_number TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'issued',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_at TIMESTAMPTZ,
  total NUMERIC(18,2) NOT NULL,
  CONSTRAINT chk_invoices_number_nonblank CHECK (btrim(invoice_number) <> ''),
  CONSTRAINT chk_invoices_total_nonneg CHECK (total >= 0),
  CONSTRAINT chk_invoices_status CHECK (status IN ('draft', 'issued', 'partially_paid', 'paid', 'void', 'credited'))
);

CREATE INDEX IF NOT EXISTS idx_invoices_customer_id
  ON invoices (customer_id);

CREATE INDEX IF NOT EXISTS idx_invoices_order_id
  ON invoices (order_id)
  WHERE order_id IS NOT NULL;

-- 02 / invoice_items
CREATE TABLE IF NOT EXISTS invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  order_item_id UUID REFERENCES order_items(id) ON DELETE RESTRICT,
  description TEXT NOT NULL,
  quantity INT NOT NULL,
  amount NUMERIC(18,2) NOT NULL,
  CONSTRAINT chk_invoice_items_desc_nonblank CHECK (btrim(description) <> ''),
  CONSTRAINT chk_invoice_items_qty_pos CHECK (quantity > 0),
  CONSTRAINT chk_invoice_items_amount_nonneg CHECK (amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id
  ON invoice_items (invoice_id);

-- 03 / invoice_payments
CREATE TABLE IF NOT EXISTS invoice_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  amount NUMERIC(18,2) NOT NULL,
  CONSTRAINT chk_invoice_payments_amount_pos CHECK (amount > 0),
  CONSTRAINT uq_invoice_payments_pair UNIQUE (invoice_id, payment_id)
);

-- 04 / supplier_bills
CREATE TABLE IF NOT EXISTS supplier_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  purchase_order_id UUID REFERENCES purchase_orders(id) ON DELETE RESTRICT,
  bill_number TEXT NOT NULL,
  due_at DATE NOT NULL,
  amount NUMERIC(18,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  CONSTRAINT chk_supplier_bills_number_nonblank CHECK (btrim(bill_number) <> ''),
  CONSTRAINT chk_supplier_bills_amount_pos CHECK (amount > 0),
  CONSTRAINT chk_supplier_bills_status CHECK (status IN ('open', 'partially_paid', 'paid', 'void')),
  CONSTRAINT uq_supplier_bills_supplier_number UNIQUE (supplier_id, bill_number)
);

-- 05 / supplier_bill_payments
CREATE TABLE IF NOT EXISTS supplier_bill_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_bill_id UUID NOT NULL REFERENCES supplier_bills(id) ON DELETE RESTRICT,
  bank_transaction_id UUID REFERENCES bank_transactions(id) ON DELETE RESTRICT,
  amount NUMERIC(18,2) NOT NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_supplier_bill_payments_amount_pos CHECK (amount > 0)
);

-- 06 / credit_notes (officially reduces invoiced amount; refund_id is optional)
CREATE TABLE IF NOT EXISTS credit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  refund_id UUID REFERENCES refunds(id) ON DELETE RESTRICT,
  amount NUMERIC(18,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued',
  CONSTRAINT chk_credit_notes_amount_pos CHECK (amount > 0),
  CONSTRAINT chk_credit_notes_status CHECK (status IN ('issued', 'applied', 'void'))
);

CREATE INDEX IF NOT EXISTS idx_credit_notes_invoice_id
  ON credit_notes (invoice_id);

-- 07 / reconciliation_runs
CREATE TABLE IF NOT EXISTS reconciliation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  CONSTRAINT chk_recon_runs_source_nonblank CHECK (btrim(source) <> ''),
  CONSTRAINT chk_recon_runs_status CHECK (status IN ('queued', 'running', 'completed', 'failed'))
);

-- 08 / reconciliation_matches
CREATE TABLE IF NOT EXISTS reconciliation_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES reconciliation_runs(id) ON DELETE RESTRICT,
  bank_transaction_id UUID REFERENCES bank_transactions(id) ON DELETE RESTRICT,
  settlement_item_id UUID REFERENCES settlement_items(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES payments(id) ON DELETE RESTRICT,
  match_method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'matched',
  CONSTRAINT chk_recon_matches_status CHECK (status IN ('matched', 'unmatched', 'reversed'))
);

CREATE INDEX IF NOT EXISTS idx_recon_matches_run_id
  ON reconciliation_matches (run_id);

-- 09 / reconciliation_exceptions
CREATE TABLE IF NOT EXISTS reconciliation_exceptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES reconciliation_runs(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES payments(id) ON DELETE RESTRICT,
  bank_transaction_id UUID REFERENCES bank_transactions(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  CONSTRAINT chk_recon_exceptions_reason_nonblank CHECK (btrim(reason) <> ''),
  CONSTRAINT chk_recon_exceptions_status CHECK (status IN ('open', 'investigating', 'resolved', 'ignored'))
);

CREATE INDEX IF NOT EXISTS idx_recon_exceptions_run_status
  ON reconciliation_exceptions (run_id, status);

-- 10 / financial_documents
CREATE TABLE IF NOT EXISTS financial_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID REFERENCES invoices(id) ON DELETE RESTRICT,
  supplier_bill_id UUID REFERENCES supplier_bills(id) ON DELETE RESTRICT,
  expense_id UUID REFERENCES expenses(id) ON DELETE RESTRICT,
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  CONSTRAINT chk_financial_documents_sha256 CHECK (sha256 ~ '^[0-9a-f]{64}$')
);

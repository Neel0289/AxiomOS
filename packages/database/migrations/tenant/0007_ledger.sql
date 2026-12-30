-- Axiom OS — Module 05 (Financial Accounting & Ledger): 12 tables
-- Source: AxiomOS_Database_Design_Handbook_Modules_01-07.pdf (pages 36-42)
-- Strict double-entry invariants, immutable posted history, ON DELETE RESTRICT on financial tables.
-- Accounting policy decisions tracked in DEC-019.

-- 01 / financial_accounts
CREATE TABLE IF NOT EXISTS financial_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL,
  parent_id UUID REFERENCES financial_accounts(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT chk_financial_accounts_code_nonblank CHECK (btrim(code) <> ''),
  CONSTRAINT chk_financial_accounts_name_nonblank CHECK (btrim(name) <> ''),
  CONSTRAINT chk_financial_accounts_type CHECK (
    account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_financial_accounts_code_upper
  ON financial_accounts (upper(code));

-- 02 / accounting_periods
CREATE TABLE IF NOT EXISTS accounting_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  closed_at TIMESTAMPTZ,
  CONSTRAINT chk_accounting_periods_window CHECK (ends_on >= starts_on),
  CONSTRAINT chk_accounting_periods_status CHECK (status IN ('open', 'closed'))
);

-- 03 / journal_entries
CREATE TABLE IF NOT EXISTS journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id UUID NOT NULL REFERENCES accounting_periods(id) ON DELETE RESTRICT,
  source_type TEXT NOT NULL,
  source_id UUID,
  status TEXT NOT NULL DEFAULT 'draft',
  posted_at TIMESTAMPTZ,
  CONSTRAINT chk_journal_entries_source_nonblank CHECK (btrim(source_type) <> ''),
  CONSTRAINT chk_journal_entries_status CHECK (status IN ('draft', 'posted', 'reversed'))
);

CREATE INDEX IF NOT EXISTS idx_journal_entries_period_status
  ON journal_entries (period_id, status);

CREATE INDEX IF NOT EXISTS idx_journal_entries_source
  ON journal_entries (source_type, source_id)
  WHERE source_id IS NOT NULL;

-- 04 / journal_lines (strictly single-sided non-negative debit OR credit)
CREATE TABLE IF NOT EXISTS journal_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_entry_id UUID NOT NULL REFERENCES journal_entries(id) ON DELETE RESTRICT,
  account_id UUID NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
  debit NUMERIC(18,2) NOT NULL DEFAULT 0.00,
  credit NUMERIC(18,2) NOT NULL DEFAULT 0.00,
  currency CHAR(3) NOT NULL,
  CONSTRAINT chk_journal_lines_nonneg CHECK (debit >= 0 AND credit >= 0),
  CONSTRAINT chk_journal_lines_single_side CHECK ((debit > 0) <> (credit > 0)),
  CONSTRAINT chk_journal_lines_currency_iso CHECK (currency ~ '^[A-Z]{3}$')
);

CREATE INDEX IF NOT EXISTS idx_journal_lines_entry_id
  ON journal_lines (journal_entry_id);

CREATE INDEX IF NOT EXISTS idx_journal_lines_account_id
  ON journal_lines (account_id);

-- 05 / expense_categories
CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  parent_id UUID REFERENCES expense_categories(id) ON DELETE RESTRICT,
  CONSTRAINT chk_expense_categories_name_nonblank CHECK (btrim(name) <> '')
);

-- 06 / expenses
CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE RESTRICT,
  journal_entry_id UUID REFERENCES journal_entries(id) ON DELETE RESTRICT,
  amount NUMERIC(18,2) NOT NULL,
  currency CHAR(3) NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  CONSTRAINT chk_expenses_amount_pos CHECK (amount > 0),
  CONSTRAINT chk_expenses_currency_iso CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT chk_expenses_status CHECK (status IN ('pending', 'approved', 'rejected', 'paid'))
);

CREATE INDEX IF NOT EXISTS idx_expenses_category_id
  ON expenses (category_id);

-- 07 / budgets
CREATE TABLE IF NOT EXISTS budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
  period_id UUID NOT NULL REFERENCES accounting_periods(id) ON DELETE RESTRICT,
  allocated_amount NUMERIC(18,2) NOT NULL,
  CONSTRAINT chk_budgets_allocated_nonneg CHECK (allocated_amount >= 0),
  CONSTRAINT uq_budgets_account_period UNIQUE (account_id, period_id)
);

-- 08 / bank_accounts
CREATE TABLE IF NOT EXISTS bank_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  financial_account_id UUID NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
  bank_name TEXT NOT NULL,
  masked_number TEXT NOT NULL,
  currency CHAR(3) NOT NULL,
  CONSTRAINT chk_bank_accounts_name_nonblank CHECK (btrim(bank_name) <> ''),
  CONSTRAINT chk_bank_accounts_masked_nonblank CHECK (btrim(masked_number) <> ''),
  CONSTRAINT chk_bank_accounts_currency_iso CHECK (currency ~ '^[A-Z]{3}$')
);

-- 09 / bank_transactions
CREATE TABLE IF NOT EXISTS bank_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_account_id UUID NOT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
  external_reference TEXT,
  amount NUMERIC(18,2) NOT NULL,
  booked_on DATE NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_tx_account_ext_ref
  ON bank_transactions (bank_account_id, external_reference)
  WHERE external_reference IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bank_tx_booked_on
  ON bank_transactions (booked_on DESC);

-- 10 / tax_rates
CREATE TABLE IF NOT EXISTS tax_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  percentage NUMERIC(8,4) NOT NULL,
  jurisdiction TEXT NOT NULL,
  valid_from DATE NOT NULL,
  CONSTRAINT chk_tax_rates_name_nonblank CHECK (btrim(name) <> ''),
  CONSTRAINT chk_tax_rates_pct_range CHECK (percentage >= 0 AND percentage <= 100),
  CONSTRAINT chk_tax_rates_jurisdiction_nonblank CHECK (btrim(jurisdiction) <> '')
);

-- 11 / tax_records
CREATE TABLE IF NOT EXISTS tax_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID REFERENCES order_items(id) ON DELETE RESTRICT,
  expense_id UUID REFERENCES expenses(id) ON DELETE RESTRICT,
  tax_rate_id UUID NOT NULL REFERENCES tax_rates(id) ON DELETE RESTRICT,
  journal_entry_id UUID REFERENCES journal_entries(id) ON DELETE RESTRICT,
  amount NUMERIC(18,2) NOT NULL,
  CONSTRAINT chk_tax_records_amount_nonneg CHECK (amount >= 0)
);

-- 12 / account_balance_snapshots
CREATE TABLE IF NOT EXISTS account_balance_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
  as_of DATE NOT NULL,
  balance NUMERIC(20,2) NOT NULL,
  CONSTRAINT uq_account_balance_snapshots_acc_date UNIQUE (account_id, as_of)
);

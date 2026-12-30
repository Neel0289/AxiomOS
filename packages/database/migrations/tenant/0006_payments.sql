-- Axiom OS — Module 04 (Payments & Settlements): 9 tables
-- Source: AxiomOS_Database_Design_Handbook_Modules_01-07.pdf (pages 29-35)
-- Cross-domain FKs normalized to orders and returns (ON DELETE RESTRICT).
-- Payment provider selection & final state machines tracked in DEC-017 & DEC-018.

-- 09 / idempotency_records (created before refunds due to FK)
CREATE TABLE IF NOT EXISTS idempotency_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operation TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  response_ref TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT uq_idempotency_op_key UNIQUE (operation, idempotency_key),
  CONSTRAINT chk_idempotency_status CHECK (status IN ('in_progress', 'completed', 'failed')),
  CONSTRAINT chk_idempotency_op_nonblank CHECK (btrim(operation) <> ''),
  CONSTRAINT chk_idempotency_key_nonblank CHECK (btrim(idempotency_key) <> '')
);

CREATE INDEX IF NOT EXISTS idx_idempotency_expires_at
  ON idempotency_records (expires_at);

-- 01 / payment_intents
CREATE TABLE IF NOT EXISTS payment_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  amount NUMERIC(18,2) NOT NULL,
  currency CHAR(3) NOT NULL,
  status TEXT NOT NULL DEFAULT 'requires_payment',
  gateway TEXT NOT NULL,
  provider_intent_id TEXT UNIQUE,
  CONSTRAINT chk_payment_intents_amount_pos CHECK (amount > 0),
  CONSTRAINT chk_payment_intents_currency_iso CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT chk_payment_intents_status CHECK (
    status IN ('requires_payment', 'processing', 'succeeded', 'failed', 'cancelled')
  )
);

CREATE INDEX IF NOT EXISTS idx_payment_intents_order_id
  ON payment_intents (order_id);

-- 02 / payment_attempts
CREATE TABLE IF NOT EXISTS payment_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id UUID NOT NULL REFERENCES payment_intents(id) ON DELETE RESTRICT,
  provider_payment_id TEXT,
  status TEXT NOT NULL,
  failure_code TEXT,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_payment_attempts_status CHECK (status IN ('pending', 'succeeded', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_intent_id
  ON payment_attempts (payment_intent_id);

-- 03 / payments
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id UUID NOT NULL REFERENCES payment_intents(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  provider_payment_id TEXT NOT NULL UNIQUE,
  captured_amount NUMERIC(18,2) NOT NULL,
  status TEXT NOT NULL,
  CONSTRAINT chk_payments_captured_nonneg CHECK (captured_amount >= 0),
  CONSTRAINT chk_payments_status CHECK (
    status IN ('captured', 'partially_refunded', 'refunded', 'disputed', 'failed')
  )
);

CREATE INDEX IF NOT EXISTS idx_payments_order_id
  ON payments (order_id);

CREATE INDEX IF NOT EXISTS idx_payments_intent_id
  ON payments (payment_intent_id);

-- 04 / refunds
CREATE TABLE IF NOT EXISTS refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  return_id UUID REFERENCES returns(id) ON DELETE RESTRICT,
  amount NUMERIC(18,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  provider_refund_id TEXT UNIQUE,
  idempotency_key_id UUID REFERENCES idempotency_records(id) ON DELETE RESTRICT,
  CONSTRAINT chk_refunds_amount_pos CHECK (amount > 0),
  CONSTRAINT chk_refunds_status CHECK (status IN ('pending', 'processing', 'succeeded', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_refunds_payment_id
  ON refunds (payment_id);

-- 05 / payment_webhook_events
CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id UUID REFERENCES payment_intents(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES payments(id) ON DELETE RESTRICT,
  provider_event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  processed_at TIMESTAMPTZ
);

-- 06 / payment_disputes
CREATE TABLE IF NOT EXISTS payment_disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  provider_dispute_id TEXT NOT NULL UNIQUE,
  amount NUMERIC(18,2) NOT NULL,
  status TEXT NOT NULL,
  CONSTRAINT chk_payment_disputes_amount_pos CHECK (amount > 0),
  CONSTRAINT chk_payment_disputes_status CHECK (status IN ('open', 'under_review', 'won', 'lost'))
);

CREATE INDEX IF NOT EXISTS idx_payment_disputes_payment_id
  ON payment_disputes (payment_id);

-- 07 / settlements
CREATE TABLE IF NOT EXISTS settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway TEXT NOT NULL,
  provider_settlement_id TEXT NOT NULL UNIQUE,
  net_amount NUMERIC(18,2) NOT NULL,
  currency CHAR(3) NOT NULL,
  settled_at TIMESTAMPTZ,
  CONSTRAINT chk_settlements_currency_iso CHECK (currency ~ '^[A-Z]{3}$')
);

-- 08 / settlement_items
CREATE TABLE IF NOT EXISTS settlement_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id UUID NOT NULL REFERENCES settlements(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES payments(id) ON DELETE RESTRICT,
  refund_id UUID REFERENCES refunds(id) ON DELETE RESTRICT,
  gross_amount NUMERIC(18,2) NOT NULL,
  fee_amount NUMERIC(18,2) NOT NULL DEFAULT 0.00,
  net_amount NUMERIC(18,2) NOT NULL,
  CONSTRAINT chk_settlement_items_fee_nonneg CHECK (fee_amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_settlement_items_settlement_id
  ON settlement_items (settlement_id);

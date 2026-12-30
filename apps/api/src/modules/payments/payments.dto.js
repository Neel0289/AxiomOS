import { formatDecimalMoney } from '@axiom/contracts';

export function toPaymentIntentDto(row, attempts, payments) {
  const dto = {
    id: row.id,
    order_id: row.order_id,
    amount: formatDecimalMoney(row.amount),
    currency: typeof row.currency === 'string' ? row.currency.trim() : row.currency,
    status: row.status,
    gateway: row.gateway,
    provider_intent_id: row.provider_intent_id ?? null,
  };
  if (Array.isArray(attempts)) dto.attempts = attempts;
  if (Array.isArray(payments)) dto.payments = payments.map(toPaymentDto);
  return dto;
}

export function toPaymentDto(row) {
  return {
    id: row.id,
    payment_intent_id: row.payment_intent_id,
    order_id: row.order_id,
    provider_payment_id: row.provider_payment_id,
    captured_amount: formatDecimalMoney(row.captured_amount),
    status: row.status,
  };
}

export function toRefundDto(row) {
  return {
    id: row.id,
    payment_id: row.payment_id,
    return_id: row.return_id ?? null,
    amount: formatDecimalMoney(row.amount),
    status: row.status,
    provider_refund_id: row.provider_refund_id ?? null,
    idempotency_key_id: row.idempotency_key_id ?? null,
  };
}

export function toDisputeDto(row) {
  return {
    id: row.id,
    payment_id: row.payment_id,
    provider_dispute_id: row.provider_dispute_id,
    amount: formatDecimalMoney(row.amount),
    status: row.status,
  };
}

export function toSettlementDto(row, items) {
  const dto = {
    id: row.id,
    gateway: row.gateway,
    provider_settlement_id: row.provider_settlement_id,
    net_amount: formatDecimalMoney(row.net_amount),
    currency: typeof row.currency === 'string' ? row.currency.trim() : row.currency,
    settled_at: row.settled_at ?? null,
  };
  if (Array.isArray(items)) {
    dto.items = items.map((i) => ({
      id: i.id,
      settlement_id: i.settlement_id,
      payment_id: i.payment_id ?? null,
      refund_id: i.refund_id ?? null,
      gross_amount: formatDecimalMoney(i.gross_amount),
      fee_amount: formatDecimalMoney(i.fee_amount),
      net_amount: formatDecimalMoney(i.net_amount),
    }));
  }
  return dto;
}

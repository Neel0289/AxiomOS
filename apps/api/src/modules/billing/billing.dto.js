import { formatDecimalMoney } from '@axiom/contracts';

export function toInvoiceDto(row, items, payments) {
  const dto = {
    id: row.id,
    customer_id: row.customer_id,
    order_id: row.order_id ?? null,
    invoice_number: row.invoice_number,
    status: row.status,
    issued_at: row.issued_at,
    due_at: row.due_at ?? null,
    total: formatDecimalMoney(row.total),
  };
  if (Array.isArray(items)) {
    dto.items = items.map((i) => ({
      id: i.id,
      invoice_id: i.invoice_id,
      order_item_id: i.order_item_id ?? null,
      description: i.description,
      quantity: Number(i.quantity),
      amount: formatDecimalMoney(i.amount),
    }));
  }
  if (Array.isArray(payments)) {
    dto.payments = payments.map((p) => ({
      id: p.id,
      invoice_id: p.invoice_id,
      payment_id: p.payment_id,
      amount: formatDecimalMoney(p.amount),
    }));
  }
  return dto;
}

export function toSupplierBillDto(row, payments) {
  const dto = {
    id: row.id,
    supplier_id: row.supplier_id,
    purchase_order_id: row.purchase_order_id ?? null,
    bill_number: row.bill_number,
    due_at: row.due_at,
    amount: formatDecimalMoney(row.amount),
    status: row.status,
  };
  if (Array.isArray(payments)) {
    dto.payments = payments.map((p) => ({
      id: p.id,
      supplier_bill_id: p.supplier_bill_id,
      bank_transaction_id: p.bank_transaction_id ?? null,
      amount: formatDecimalMoney(p.amount),
      paid_at: p.paid_at,
    }));
  }
  return dto;
}

export function toCreditNoteDto(row) {
  return {
    id: row.id,
    invoice_id: row.invoice_id,
    refund_id: row.refund_id ?? null,
    amount: formatDecimalMoney(row.amount),
    status: row.status,
  };
}

export function toReconRunDto(row, matches, exceptions) {
  const dto = {
    id: row.id,
    started_at: row.started_at,
    finished_at: row.finished_at ?? null,
    source: row.source,
    status: row.status,
  };
  if (Array.isArray(matches)) dto.matches = matches;
  if (Array.isArray(exceptions)) dto.exceptions = exceptions;
  return dto;
}

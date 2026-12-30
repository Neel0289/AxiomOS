import { formatDecimalMoney } from '@axiom/contracts';

export function toAccountDto(row) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    account_type: row.account_type,
    parent_id: row.parent_id ?? null,
    is_active: Boolean(row.is_active),
  };
}

export function toPeriodDto(row) {
  return {
    id: row.id,
    starts_on: row.starts_on,
    ends_on: row.ends_on,
    status: row.status,
    closed_at: row.closed_at ?? null,
  };
}

export function toJournalLineDto(row) {
  return {
    id: row.id,
    journal_entry_id: row.journal_entry_id,
    account_id: row.account_id,
    account_code: row.account_code ?? undefined,
    debit: formatDecimalMoney(row.debit),
    credit: formatDecimalMoney(row.credit),
    currency: typeof row.currency === 'string' ? row.currency.trim() : row.currency,
  };
}

export function toJournalEntryDto(row, lines) {
  const dto = {
    id: row.id,
    period_id: row.period_id,
    source_type: row.source_type,
    source_id: row.source_id ?? null,
    status: row.status,
    posted_at: row.posted_at ?? null,
  };
  if (Array.isArray(lines)) dto.lines = lines.map(toJournalLineDto);
  return dto;
}

export function toExpenseDto(row) {
  return {
    id: row.id,
    category_id: row.category_id,
    category_name: row.category_name ?? undefined,
    supplier_id: row.supplier_id ?? null,
    journal_entry_id: row.journal_entry_id ?? null,
    amount: formatDecimalMoney(row.amount),
    currency: typeof row.currency === 'string' ? row.currency.trim() : row.currency,
    status: row.status,
  };
}

export function toBudgetDto(row) {
  return {
    id: row.id,
    account_id: row.account_id,
    period_id: row.period_id,
    allocated_amount: formatDecimalMoney(row.allocated_amount),
  };
}

export function toBankAccountDto(row) {
  return {
    id: row.id,
    financial_account_id: row.financial_account_id,
    bank_name: row.bank_name,
    masked_number: row.masked_number,
    currency: typeof row.currency === 'string' ? row.currency.trim() : row.currency,
  };
}

export function toBankTxDto(row) {
  return {
    id: row.id,
    bank_account_id: row.bank_account_id,
    external_reference: row.external_reference ?? null,
    amount: formatDecimalMoney(row.amount),
    booked_on: row.booked_on,
  };
}

export function toTaxRateDto(row) {
  return {
    id: row.id,
    name: row.name,
    percentage: String(row.percentage),
    jurisdiction: row.jurisdiction,
    valid_from: row.valid_from,
  };
}

export function toTaxRecordDto(row) {
  return {
    id: row.id,
    order_item_id: row.order_item_id ?? null,
    expense_id: row.expense_id ?? null,
    tax_rate_id: row.tax_rate_id,
    journal_entry_id: row.journal_entry_id ?? null,
    amount: formatDecimalMoney(row.amount),
  };
}

import { formatDecimalMoney } from '@axiom/contracts';

export function toPriceHistoryDto(row) {
  return {
    id: row.id,
    variant_id: row.variant_id,
    amount: formatDecimalMoney(row.amount),
    currency: typeof row.currency === 'string' ? row.currency.trim() : row.currency,
    effective_from: row.effective_from,
  };
}

export function toVariantDto(row, priceHistory) {
  const effectivePrice = row.effective_amount ?? row.price;
  const effectiveCurrency = row.effective_currency ?? row.currency;
  const dto = {
    id: row.id,
    product_id: row.product_id,
    sku: row.sku,
    attributes: row.attributes ?? {},
    price: formatDecimalMoney(effectivePrice),
    currency: typeof effectiveCurrency === 'string' ? effectiveCurrency.trim() : effectiveCurrency,
    effective_from: row.effective_from ?? null,
    listed_price: formatDecimalMoney(row.price),
  };
  if (Array.isArray(priceHistory)) {
    dto.price_history = priceHistory.map(toPriceHistoryDto);
  }
  return dto;
}

export function toProductDto(row, variants) {
  const dto = {
    id: row.id,
    category_id: row.category_id ?? null,
    category_name: row.category_name ?? null,
    sku: row.sku,
    name: row.name,
    product_type: row.product_type,
    status: row.status,
    description: row.description ?? null,
  };
  if (Array.isArray(variants)) {
    dto.variants = variants;
  }
  return dto;
}

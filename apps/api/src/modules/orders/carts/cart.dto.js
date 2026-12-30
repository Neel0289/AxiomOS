import { formatDecimalMoney } from '@axiom/contracts';

export function toCartItemDto(row) {
  return {
    id: row.id,
    cart_id: row.cart_id,
    variant_id: row.variant_id,
    product_id: row.product_id ?? undefined,
    product_type: row.product_type ?? undefined,
    sku: row.sku ?? undefined,
    quantity: row.quantity,
    unit_price_snapshot: formatDecimalMoney(row.unit_price_snapshot),
    currency: typeof row.currency === 'string' ? row.currency.trim() : row.currency,
  };
}

export function toCartDto(cart, items = []) {
  return {
    id: cart.id,
    customer_id: cart.customer_id ?? null,
    status: cart.status,
    created_at: cart.created_at,
    last_activity_at: cart.last_activity_at,
    expires_at: cart.expires_at ?? null,
    items: items.map(toCartItemDto),
  };
}

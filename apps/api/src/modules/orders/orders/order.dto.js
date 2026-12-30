import { formatDecimalMoney } from '@axiom/contracts';

export function toOrderItemDto(row) {
  return {
    id: row.id,
    order_id: row.order_id,
    variant_id: row.variant_id,
    quantity: row.quantity,
    unit_price: formatDecimalMoney(row.unit_price),
    tax_amount: formatDecimalMoney(row.tax_amount),
  };
}

export function toOrderDto(order, items, shipments) {
  const dto = {
    id: order.id,
    customer_id: order.customer_id,
    shipping_address_id: order.shipping_address_id ?? null,
    discount_id: order.discount_id ?? null,
    status: order.status,
    currency: typeof order.currency === 'string' ? order.currency.trim() : order.currency,
    total_amount: formatDecimalMoney(order.total_amount),
    placed_at: order.placed_at,
  };
  if (Array.isArray(items)) {
    dto.items = items.map(toOrderItemDto);
  }
  if (Array.isArray(shipments)) {
    dto.shipments = shipments;
  }
  return dto;
}

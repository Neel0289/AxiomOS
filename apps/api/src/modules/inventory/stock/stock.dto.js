export function toInventoryItemDto(row) {
  return {
    id: row.id,
    variant_id: row.variant_id,
    warehouse_id: row.warehouse_id,
    warehouse_code: row.warehouse_code ?? undefined,
    variant_sku: row.variant_sku ?? undefined,
    on_hand: Number(row.on_hand),
    reserved: Number(row.reserved),
    available: Number(row.on_hand) - Number(row.reserved),
    version: Number(row.version),
  };
}

export function toStockMovementDto(row) {
  return {
    id: row.id,
    inventory_item_id: row.inventory_item_id,
    order_item_id: row.order_item_id ?? null,
    purchase_order_item_id: row.purchase_order_item_id ?? null,
    quantity_delta: Number(row.quantity_delta),
    reason: row.reason,
    occurred_at: row.occurred_at,
  };
}

export function toStockAdjustmentDto(row) {
  return {
    id: row.id,
    inventory_item_id: row.inventory_item_id,
    quantity_delta: Number(row.quantity_delta),
    reason: row.reason,
    approved_by: row.approved_by ?? null,
    status: row.approved_by ? 'approved' : 'pending',
  };
}

export function toStockReservationDto(row) {
  return {
    id: row.id,
    inventory_item_id: row.inventory_item_id,
    order_item_id: row.order_item_id,
    quantity: Number(row.quantity),
    status: row.status,
    expires_at: row.expires_at,
  };
}

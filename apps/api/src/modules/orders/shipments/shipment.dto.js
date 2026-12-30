export function toShipmentItemDto(row) {
  return {
    id: row.id,
    shipment_id: row.shipment_id,
    order_item_id: row.order_item_id,
    quantity: row.quantity,
  };
}

export function toShipmentDto(row, items) {
  const dto = {
    id: row.id,
    order_id: row.order_id,
    carrier: row.carrier,
    tracking_number: row.tracking_number ?? null,
    status: row.status,
  };
  if (Array.isArray(items)) {
    dto.items = items.map(toShipmentItemDto);
  }
  return dto;
}

export function toReturnItemDto(row) {
  return {
    id: row.id,
    return_id: row.return_id,
    order_item_id: row.order_item_id,
    quantity: row.quantity,
  };
}

export function toReturnDto(row, items) {
  const dto = {
    id: row.id,
    order_id: row.order_id,
    customer_id: row.customer_id,
    status: row.status,
    reason: row.reason,
  };
  if (Array.isArray(items)) {
    dto.items = items.map(toReturnItemDto);
  }
  return dto;
}

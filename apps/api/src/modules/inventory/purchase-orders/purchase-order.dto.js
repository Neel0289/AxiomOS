import { formatDecimalMoney } from '@axiom/contracts';

export function toPurchaseOrderItemDto(row) {
  return {
    id: row.id,
    purchase_order_id: row.purchase_order_id,
    variant_id: row.variant_id,
    quantity: Number(row.quantity),
    unit_cost: formatDecimalMoney(row.unit_cost),
  };
}

export function toPurchaseOrderDto(po, items) {
  const dto = {
    id: po.id,
    supplier_id: po.supplier_id,
    warehouse_id: po.warehouse_id,
    status: po.status,
    ordered_at: po.ordered_at ?? null,
  };
  if (Array.isArray(items)) {
    dto.items = items.map(toPurchaseOrderItemDto);
  }
  return dto;
}

export function toGoodsReceiptDto(receipt, items) {
  return {
    id: receipt.id,
    purchase_order_id: receipt.purchase_order_id,
    warehouse_id: receipt.warehouse_id,
    received_at: receipt.received_at,
    items: items.map((i) => ({
      id: i.id,
      goods_receipt_id: i.goods_receipt_id,
      purchase_order_item_id: i.purchase_order_item_id,
      quantity_received: Number(i.quantity_received),
    })),
  };
}

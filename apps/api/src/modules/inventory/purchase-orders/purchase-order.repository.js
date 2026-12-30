export function createPurchaseOrderRepository() {
  return {
    async list(client, { limit, status, supplierId }) {
      const conditions = [];
      const values = [];
      if (status) {
        values.push(status);
        conditions.push(`status = $${values.length}`);
      }
      if (supplierId) {
        values.push(supplierId);
        conditions.push(`supplier_id = $${values.length}`);
      }
      values.push(limit);
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const res = await client.query(
        `SELECT id, supplier_id, warehouse_id, status, ordered_at
         FROM purchase_orders ${whereClause} ORDER BY id ASC LIMIT $${values.length}`,
        values,
      );
      return res.rows;
    },
    async findById(client, poId) {
      const res = await client.query(
        `SELECT id, supplier_id, warehouse_id, status, ordered_at FROM purchase_orders WHERE id = $1 LIMIT 1`,
        [poId],
      );
      return res.rows[0] || null;
    },
    async findByIdForUpdate(client, poId) {
      const res = await client.query(
        `SELECT id, supplier_id, warehouse_id, status, ordered_at FROM purchase_orders WHERE id = $1 FOR UPDATE`,
        [poId],
      );
      return res.rows[0] || null;
    },
    async listItems(client, poIds) {
      if (poIds.length === 0) return [];
      const res = await client.query(
        `SELECT id, purchase_order_id, variant_id, quantity, unit_cost
         FROM purchase_order_items WHERE purchase_order_id = ANY($1::uuid[]) ORDER BY id ASC`,
        [poIds],
      );
      return res.rows;
    },
    async createPO(client, { supplierId, warehouseId }) {
      const res = await client.query(
        `INSERT INTO purchase_orders (supplier_id, warehouse_id, status, ordered_at)
         VALUES ($1, $2, 'draft', NULL)
         RETURNING id, supplier_id, warehouse_id, status, ordered_at`,
        [supplierId, warehouseId],
      );
      return res.rows[0];
    },
    async createPOItem(client, { poId, variantId, quantity, unitCost }) {
      const res = await client.query(
        `INSERT INTO purchase_order_items (purchase_order_id, variant_id, quantity, unit_cost)
         VALUES ($1, $2, $3, $4)
         RETURNING id, purchase_order_id, variant_id, quantity, unit_cost`,
        [poId, variantId, quantity, unitCost],
      );
      return res.rows[0];
    },
    async submitPO(client, poId) {
      const res = await client.query(
        `UPDATE purchase_orders SET status = 'submitted', ordered_at = now()
         WHERE id = $1 AND status = 'draft'
         RETURNING id, supplier_id, warehouse_id, status, ordered_at`,
        [poId],
      );
      return res.rows[0] || null;
    },
    async updatePOStatus(client, poId, status) {
      const res = await client.query(
        `UPDATE purchase_orders SET status = $2 WHERE id = $1
         RETURNING id, supplier_id, warehouse_id, status, ordered_at`,
        [poId, status],
      );
      return res.rows[0] || null;
    },
    async sumReceivedByPOItemIds(client, poItemIds) {
      if (poItemIds.length === 0) return new Map();
      const res = await client.query(
        `SELECT purchase_order_item_id, COALESCE(SUM(quantity_received), 0)::int AS received_qty
         FROM goods_receipt_items
         WHERE purchase_order_item_id = ANY($1::uuid[])
         GROUP BY purchase_order_item_id`,
        [poItemIds],
      );
      return new Map(res.rows.map((r) => [r.purchase_order_item_id, Number(r.received_qty)]));
    },
    async createGoodsReceipt(client, { poId, warehouseId }) {
      const res = await client.query(
        `INSERT INTO goods_receipts (purchase_order_id, warehouse_id, received_at)
         VALUES ($1, $2, now())
         RETURNING id, purchase_order_id, warehouse_id, received_at`,
        [poId, warehouseId],
      );
      return res.rows[0];
    },
    async createGoodsReceiptItem(client, { goodsReceiptId, poItemId, quantityReceived }) {
      const res = await client.query(
        `INSERT INTO goods_receipt_items (goods_receipt_id, purchase_order_item_id, quantity_received)
         VALUES ($1, $2, $3)
         RETURNING id, goods_receipt_id, purchase_order_item_id, quantity_received`,
        [goodsReceiptId, poItemId, quantityReceived],
      );
      return res.rows[0];
    },
  };
}

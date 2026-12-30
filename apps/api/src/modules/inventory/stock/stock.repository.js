export function createStockRepository() {
  return {
    async listInventory(client, { limit, variantId, warehouseId }) {
      const conditions = [];
      const values = [];
      if (variantId) {
        values.push(variantId);
        conditions.push(`ii.variant_id = $${values.length}`);
      }
      if (warehouseId) {
        values.push(warehouseId);
        conditions.push(`ii.warehouse_id = $${values.length}`);
      }
      values.push(limit);
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const res = await client.query(
        `SELECT ii.id, ii.variant_id, ii.warehouse_id, ii.on_hand, ii.reserved, ii.version,
                w.code AS warehouse_code, v.sku AS variant_sku
         FROM inventory_items ii
         JOIN warehouses w ON w.id = ii.warehouse_id
         JOIN product_variants v ON v.id = ii.variant_id
         ${whereClause}
         ORDER BY ii.id ASC
         LIMIT $${values.length}`,
        values,
      );
      return res.rows;
    },

    async findInventoryItemById(client, inventoryItemId) {
      const res = await client.query(
        `SELECT id, variant_id, warehouse_id, on_hand, reserved, version
         FROM inventory_items WHERE id = $1 LIMIT 1`,
        [inventoryItemId],
      );
      return res.rows[0] || null;
    },

    async findInventoryItemByIdForUpdate(client, inventoryItemId) {
      const res = await client.query(
        `SELECT id, variant_id, warehouse_id, on_hand, reserved, version
         FROM inventory_items WHERE id = $1 FOR UPDATE`,
        [inventoryItemId],
      );
      return res.rows[0] || null;
    },

    async findReservableItemsForVariantForUpdate(client, variantId) {
      const res = await client.query(
        `SELECT id, variant_id, warehouse_id, on_hand, reserved, version
         FROM inventory_items
         WHERE variant_id = $1 AND (on_hand - reserved) > 0
         ORDER BY id ASC
         FOR UPDATE`,
        [variantId],
      );
      return res.rows;
    },

    async upsertInventoryOnReceipt(client, { warehouseId, variantId, qtyAdded }) {
      const res = await client.query(
        `INSERT INTO inventory_items (warehouse_id, variant_id, on_hand, reserved, version)
         VALUES ($1, $2, $3, 0, 1)
         ON CONFLICT (warehouse_id, variant_id)
         DO UPDATE SET on_hand = inventory_items.on_hand + EXCLUDED.on_hand,
                       version = inventory_items.version + 1
         RETURNING id, variant_id, warehouse_id, on_hand, reserved, version`,
        [warehouseId, variantId, qtyAdded],
      );
      return res.rows[0];
    },

    async applyStockDeltaOptimistic(client, { inventoryItemId, delta, expectedVersion }) {
      const res = await client.query(
        `UPDATE inventory_items
         SET on_hand = on_hand + $2,
             version = version + 1
         WHERE id = $1
           AND version = $3
           AND (on_hand + $2) >= reserved
           AND (on_hand + $2) >= 0
         RETURNING id, variant_id, warehouse_id, on_hand, reserved, version`,
        [inventoryItemId, delta, expectedVersion],
      );
      return res.rows[0] || null;
    },

    async incrementReserved(client, { inventoryItemId, qty, expectedVersion }) {
      const res = await client.query(
        `UPDATE inventory_items
         SET reserved = reserved + $2,
             version = version + 1
         WHERE id = $1 AND version = $3 AND (on_hand - reserved) >= $2
         RETURNING id, variant_id, warehouse_id, on_hand, reserved, version`,
        [inventoryItemId, qty, expectedVersion],
      );
      return res.rows[0] || null;
    },

    async decrementReserved(client, { inventoryItemId, qty }) {
      const res = await client.query(
        `UPDATE inventory_items
         SET reserved = GREATEST(0, reserved - $2),
             version = version + 1
         WHERE id = $1
         RETURNING id, variant_id, warehouse_id, on_hand, reserved, version`,
        [inventoryItemId, qty],
      );
      return res.rows[0] || null;
    },

    async listMovements(client, inventoryItemId, limit) {
      const res = await client.query(
        `SELECT id, inventory_item_id, order_item_id, purchase_order_item_id, quantity_delta, reason, occurred_at
         FROM stock_movements
         WHERE inventory_item_id = $1
         ORDER BY occurred_at DESC, id DESC
         LIMIT $2`,
        [inventoryItemId, limit],
      );
      return res.rows;
    },

    async insertMovement(
      client,
      { inventoryItemId, orderItemId = null, purchaseOrderItemId = null, quantityDelta, reason },
    ) {
      const res = await client.query(
        `INSERT INTO stock_movements (inventory_item_id, order_item_id, purchase_order_item_id, quantity_delta, reason, occurred_at)
         VALUES ($1, $2, $3, $4, $5, now())
         RETURNING id, inventory_item_id, order_item_id, purchase_order_item_id, quantity_delta, reason, occurred_at`,
        [inventoryItemId, orderItemId, purchaseOrderItemId, quantityDelta, reason],
      );
      return res.rows[0];
    },

    async createAdjustment(client, { inventoryItemId, quantityDelta, reason }) {
      const res = await client.query(
        `INSERT INTO stock_adjustments (inventory_item_id, quantity_delta, reason, approved_by)
         VALUES ($1, $2, $3, NULL)
         RETURNING id, inventory_item_id, quantity_delta, reason, approved_by`,
        [inventoryItemId, quantityDelta, reason],
      );
      return res.rows[0];
    },

    async findAdjustmentForUpdate(client, adjustmentId) {
      const res = await client.query(
        `SELECT id, inventory_item_id, quantity_delta, reason, approved_by
         FROM stock_adjustments
         WHERE id = $1
         FOR UPDATE`,
        [adjustmentId],
      );
      return res.rows[0] || null;
    },

    async markAdjustmentApproved(client, adjustmentId, approvedBy) {
      const res = await client.query(
        `UPDATE stock_adjustments
         SET approved_by = $2
         WHERE id = $1 AND approved_by IS NULL
         RETURNING id, inventory_item_id, quantity_delta, reason, approved_by`,
        [adjustmentId, approvedBy],
      );
      return res.rows[0] || null;
    },

    async listReservationsByItem(client, inventoryItemId, limit) {
      const res = await client.query(
        `SELECT id, inventory_item_id, order_item_id, quantity, status, expires_at
         FROM stock_reservations
         WHERE inventory_item_id = $1
         ORDER BY expires_at ASC
         LIMIT $2`,
        [inventoryItemId, limit],
      );
      return res.rows;
    },

    async createReservation(client, { inventoryItemId, orderItemId, quantity, expiresAt }) {
      const res = await client.query(
        `INSERT INTO stock_reservations (inventory_item_id, order_item_id, quantity, status, expires_at)
         VALUES ($1, $2, $3, 'active', $4::timestamptz)
         RETURNING id, inventory_item_id, order_item_id, quantity, status, expires_at`,
        [inventoryItemId, orderItemId, quantity, expiresAt],
      );
      return res.rows[0];
    },

    async findActiveReservationsByOrderForUpdate(client, orderId) {
      const res = await client.query(
        `SELECT sr.id, sr.inventory_item_id, sr.order_item_id, sr.quantity, sr.status
         FROM stock_reservations sr
         JOIN order_items oi ON oi.id = sr.order_item_id
         WHERE oi.order_id = $1 AND sr.status = 'active'
         ORDER BY sr.inventory_item_id ASC, sr.id ASC
         FOR UPDATE`,
        [orderId],
      );
      return res.rows;
    },

    async updateReservationStatus(client, reservationId, status) {
      await client.query(`UPDATE stock_reservations SET status = $2 WHERE id = $1`, [
        reservationId,
        status,
      ]);
    },
  };
}

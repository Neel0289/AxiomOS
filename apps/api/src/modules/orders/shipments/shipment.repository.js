export function createShipmentRepository() {
  return {
    async listShipmentsByOrder(client, orderId) {
      const res = await client.query(
        `SELECT id, order_id, tracking_number, carrier, status
         FROM shipments
         WHERE order_id = $1
         ORDER BY id ASC`,
        [orderId],
      );
      return res.rows;
    },

    async findShipmentByIdForUpdate(client, shipmentId) {
      const res = await client.query(
        `SELECT id, order_id, tracking_number, carrier, status
         FROM shipments
         WHERE id = $1
         FOR UPDATE`,
        [shipmentId],
      );
      return res.rows[0] || null;
    },

    async listShipmentItemsByShipmentIds(client, shipmentIds) {
      if (shipmentIds.length === 0) return [];
      const res = await client.query(
        `SELECT id, shipment_id, order_item_id, quantity
         FROM shipment_items
         WHERE shipment_id = ANY($1::uuid[])
         ORDER BY id ASC`,
        [shipmentIds],
      );
      return res.rows;
    },

    async sumShippedQuantitiesByOrderItem(client, orderItemIds) {
      if (orderItemIds.length === 0) return new Map();
      const res = await client.query(
        `SELECT si.order_item_id, COALESCE(SUM(si.quantity), 0)::int AS shipped_qty
         FROM shipment_items si
         JOIN shipments s ON s.id = si.shipment_id
         WHERE si.order_item_id = ANY($1::uuid[]) AND s.status <> 'cancelled'
         GROUP BY si.order_item_id`,
        [orderItemIds],
      );
      return new Map(res.rows.map((r) => [r.order_item_id, Number(r.shipped_qty)]));
    },

    async createShipment(client, { orderId, carrier, trackingNumber }) {
      const res = await client.query(
        `INSERT INTO shipments (order_id, carrier, tracking_number, status)
         VALUES ($1, $2, $3, 'pending')
         RETURNING id, order_id, tracking_number, carrier, status`,
        [orderId, carrier, trackingNumber ?? null],
      );
      return res.rows[0];
    },

    async createShipmentItem(client, { shipmentId, orderItemId, quantity }) {
      const res = await client.query(
        `INSERT INTO shipment_items (shipment_id, order_item_id, quantity)
         VALUES ($1, $2, $3)
         RETURNING id, shipment_id, order_item_id, quantity`,
        [shipmentId, orderItemId, quantity],
      );
      return res.rows[0];
    },

    async updateShipment(client, shipmentId, patch) {
      const fields = [];
      const values = [shipmentId];
      if (patch.carrier !== undefined) {
        values.push(patch.carrier);
        fields.push(`carrier = $${values.length}`);
      }
      if (patch.hasTrackingNumber) {
        values.push(patch.trackingNumber ?? null);
        fields.push(`tracking_number = $${values.length}`);
      }
      if (patch.status !== undefined) {
        values.push(patch.status);
        fields.push(`status = $${values.length}`);
      }
      const res = await client.query(
        `UPDATE shipments
         SET ${fields.join(', ')}
         WHERE id = $1
         RETURNING id, order_id, tracking_number, carrier, status`,
        values,
      );
      return res.rows[0] || null;
    },
  };
}

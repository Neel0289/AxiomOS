export function createReturnRepository() {
  return {
    async findReturnById(client, returnId) {
      const res = await client.query(
        `SELECT id, order_id, customer_id, status, reason
         FROM returns
         WHERE id = $1
         LIMIT 1`,
        [returnId],
      );
      return res.rows[0] || null;
    },

    async findReturnByIdForUpdate(client, returnId) {
      const res = await client.query(
        `SELECT id, order_id, customer_id, status, reason
         FROM returns
         WHERE id = $1
         FOR UPDATE`,
        [returnId],
      );
      return res.rows[0] || null;
    },

    async listReturnItems(client, returnId) {
      const res = await client.query(
        `SELECT id, return_id, order_item_id, quantity
         FROM return_items
         WHERE return_id = $1
         ORDER BY id ASC`,
        [returnId],
      );
      return res.rows;
    },

    async sumReturnedQuantitiesByOrderItem(client, orderItemIds) {
      if (orderItemIds.length === 0) return new Map();
      const res = await client.query(
        `SELECT ri.order_item_id, COALESCE(SUM(ri.quantity), 0)::int AS returned_qty
         FROM return_items ri
         JOIN returns r ON r.id = ri.return_id
         WHERE ri.order_item_id = ANY($1::uuid[]) AND r.status NOT IN ('rejected', 'cancelled')
         GROUP BY ri.order_item_id`,
        [orderItemIds],
      );
      return new Map(res.rows.map((r) => [r.order_item_id, Number(r.returned_qty)]));
    },

    async createReturn(client, { orderId, customerId, reason }) {
      const res = await client.query(
        `INSERT INTO returns (order_id, customer_id, status, reason)
         VALUES ($1, $2, 'requested', $3)
         RETURNING id, order_id, customer_id, status, reason`,
        [orderId, customerId, reason],
      );
      return res.rows[0];
    },

    async createReturnItem(client, { returnId, orderItemId, quantity }) {
      const res = await client.query(
        `INSERT INTO return_items (return_id, order_item_id, quantity)
         VALUES ($1, $2, $3)
         RETURNING id, return_id, order_item_id, quantity`,
        [returnId, orderItemId, quantity],
      );
      return res.rows[0];
    },

    async updateReturnStatus(client, returnId, status) {
      const res = await client.query(
        `UPDATE returns
         SET status = $2
         WHERE id = $1
         RETURNING id, order_id, customer_id, status, reason`,
        [returnId, status],
      );
      return res.rows[0] || null;
    },
  };
}

export function createOrderRepository() {
  return {
    async createOrder(
      client,
      { customerId, shippingAddressId, discountId, currency, totalAmount },
    ) {
      const res = await client.query(
        `INSERT INTO orders (customer_id, shipping_address_id, discount_id, status, currency, total_amount, placed_at)
         VALUES ($1, $2, $3, 'pending', $4, $5, now())
         RETURNING id, customer_id, shipping_address_id, discount_id, status, currency, total_amount, placed_at`,
        [customerId, shippingAddressId ?? null, discountId ?? null, currency, totalAmount],
      );
      return res.rows[0];
    },

    async createOrderItem(client, { orderId, variantId, quantity, unitPrice, taxAmount }) {
      const res = await client.query(
        `INSERT INTO order_items (order_id, variant_id, quantity, unit_price, tax_amount)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, order_id, variant_id, quantity, unit_price, tax_amount`,
        [orderId, variantId, quantity, unitPrice, taxAmount],
      );
      return res.rows[0];
    },

    async listOrders(client, { limit, cursor, customerId, status }) {
      const conditions = [];
      const values = [];
      if (customerId) {
        values.push(customerId);
        conditions.push(`customer_id = $${values.length}`);
      }
      if (status) {
        values.push(status);
        conditions.push(`status = $${values.length}`);
      }
      if (cursor) {
        values.push(cursor);
        conditions.push(`id > $${values.length}`);
      }
      values.push(limit + 1);
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const res = await client.query(
        `SELECT id, customer_id, shipping_address_id, discount_id, status, currency, total_amount, placed_at
         FROM orders
         ${whereClause}
         ORDER BY id ASC
         LIMIT $${values.length}`,
        values,
      );
      return res.rows;
    },

    async findOrderById(client, orderId) {
      const res = await client.query(
        `SELECT id, customer_id, shipping_address_id, discount_id, status, currency, total_amount, placed_at
         FROM orders
         WHERE id = $1
         LIMIT 1`,
        [orderId],
      );
      return res.rows[0] || null;
    },

    async findOrderByIdForUpdate(client, orderId) {
      const res = await client.query(
        `SELECT id, customer_id, shipping_address_id, discount_id, status, currency, total_amount, placed_at
         FROM orders
         WHERE id = $1
         FOR UPDATE`,
        [orderId],
      );
      return res.rows[0] || null;
    },

    async listOrderItems(client, orderIds) {
      if (orderIds.length === 0) return [];
      const res = await client.query(
        `SELECT id, order_id, variant_id, quantity, unit_price, tax_amount
         FROM order_items
         WHERE order_id = ANY($1::uuid[])
         ORDER BY id ASC`,
        [orderIds],
      );
      return res.rows;
    },

    async updateOrderStatus(client, orderId, status) {
      const res = await client.query(
        `UPDATE orders
         SET status = $2
         WHERE id = $1
         RETURNING id, customer_id, shipping_address_id, discount_id, status, currency, total_amount, placed_at`,
        [orderId, status],
      );
      return res.rows[0] || null;
    },
  };
}

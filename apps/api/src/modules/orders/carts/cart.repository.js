export function createCartRepository() {
  return {
    async createCart(client, { customerId, expiresAt }) {
      const res = await client.query(
        `INSERT INTO carts (customer_id, status, created_at, last_activity_at, expires_at)
         VALUES ($1, 'active', now(), now(), $2::timestamptz)
         RETURNING id, customer_id, status, created_at, last_activity_at, expires_at`,
        [customerId ?? null, expiresAt],
      );
      return res.rows[0];
    },

    async findCartById(client, cartId) {
      const res = await client.query(
        `SELECT id, customer_id, status, created_at, last_activity_at, expires_at
         FROM carts
         WHERE id = $1
         LIMIT 1`,
        [cartId],
      );
      return res.rows[0] || null;
    },

    async findCartByIdForUpdate(client, cartId) {
      const res = await client.query(
        `SELECT id, customer_id, status, created_at, last_activity_at, expires_at
         FROM carts
         WHERE id = $1
         FOR UPDATE`,
        [cartId],
      );
      return res.rows[0] || null;
    },

    async touchCartActivity(client, cartId, expiresAt) {
      const res = await client.query(
        `UPDATE carts
         SET last_activity_at = now(), expires_at = $2::timestamptz
         WHERE id = $1
         RETURNING id, customer_id, status, created_at, last_activity_at, expires_at`,
        [cartId, expiresAt],
      );
      return res.rows[0] || null;
    },

    async markCartCheckedOut(client, cartId) {
      const res = await client.query(
        `UPDATE carts
         SET status = 'checked_out', last_activity_at = now()
         WHERE id = $1
         RETURNING id, status, last_activity_at`,
        [cartId],
      );
      return res.rows[0] || null;
    },

    async markCartExpired(client, cartId) {
      await client.query(
        `UPDATE carts SET status = 'expired' WHERE id = $1 AND status = 'active'`,
        [cartId],
      );
    },

    async listCartItemsWithVariant(client, cartId) {
      const res = await client.query(
        `SELECT ci.id, ci.cart_id, ci.variant_id, ci.quantity, ci.unit_price_snapshot,
                v.product_id, v.sku, v.price AS listed_price, v.currency,
                p.product_type, p.status AS product_status,
                ep.amount AS effective_amount, ep.currency AS effective_currency
         FROM cart_items ci
         JOIN product_variants v ON v.id = ci.variant_id
         JOIN products p ON p.id = v.product_id
         LEFT JOIN LATERAL (
           SELECT pp.amount, pp.currency
           FROM product_prices pp
           WHERE pp.variant_id = v.id AND pp.effective_from <= now()
           ORDER BY pp.effective_from DESC
           LIMIT 1
         ) ep ON true
         WHERE ci.cart_id = $1
         ORDER BY ci.id ASC`,
        [cartId],
      );
      return res.rows;
    },

    async findVariantWithPrice(client, variantId) {
      const res = await client.query(
        `SELECT v.id, v.product_id, v.sku, v.price AS listed_price, v.currency,
                p.product_type, p.status AS product_status,
                ep.amount AS effective_amount, ep.currency AS effective_currency
         FROM product_variants v
         JOIN products p ON p.id = v.product_id
         LEFT JOIN LATERAL (
           SELECT pp.amount, pp.currency
           FROM product_prices pp
           WHERE pp.variant_id = v.id AND pp.effective_from <= now()
           ORDER BY pp.effective_from DESC
           LIMIT 1
         ) ep ON true
         WHERE v.id = $1
         LIMIT 1`,
        [variantId],
      );
      return res.rows[0] || null;
    },

    async upsertCartItem(client, { cartId, variantId, quantity, unitPriceSnapshot }) {
      const res = await client.query(
        `INSERT INTO cart_items (cart_id, variant_id, quantity, unit_price_snapshot)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (cart_id, variant_id)
         DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity,
                       unit_price_snapshot = EXCLUDED.unit_price_snapshot
         RETURNING id, cart_id, variant_id, quantity, unit_price_snapshot`,
        [cartId, variantId, quantity, unitPriceSnapshot],
      );
      return res.rows[0];
    },

    async findCartItem(client, cartId, itemId) {
      const res = await client.query(
        `SELECT id, cart_id, variant_id, quantity, unit_price_snapshot
         FROM cart_items
         WHERE id = $1 AND cart_id = $2
         LIMIT 1`,
        [itemId, cartId],
      );
      return res.rows[0] || null;
    },

    async updateCartItemQuantity(client, cartId, itemId, quantity) {
      const res = await client.query(
        `UPDATE cart_items
         SET quantity = $3
         WHERE id = $1 AND cart_id = $2
         RETURNING id, cart_id, variant_id, quantity, unit_price_snapshot`,
        [itemId, cartId, quantity],
      );
      return res.rows[0] || null;
    },

    async deleteCartItem(client, cartId, itemId) {
      const res = await client.query(
        `DELETE FROM cart_items
         WHERE id = $1 AND cart_id = $2
         RETURNING id`,
        [itemId, cartId],
      );
      return res.rows[0] || null;
    },
  };
}

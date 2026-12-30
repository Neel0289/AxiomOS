export function createReviewRepository() {
  return {
    async listByProduct(client, productId, limit) {
      const res = await client.query(
        `SELECT id, customer_id, product_id, rating, comment
         FROM reviews
         WHERE product_id = $1
         ORDER BY id ASC
         LIMIT $2`,
        [productId, limit],
      );
      return res.rows;
    },

    async findByCustomerAndProduct(client, customerId, productId) {
      const res = await client.query(
        `SELECT id FROM reviews
         WHERE customer_id = $1 AND product_id = $2
         LIMIT 1`,
        [customerId, productId],
      );
      return res.rows[0] || null;
    },

    async create(client, { customerId, productId, rating, comment }) {
      const res = await client.query(
        `INSERT INTO reviews (customer_id, product_id, rating, comment)
         VALUES ($1, $2, $3, $4)
         RETURNING id, customer_id, product_id, rating, comment`,
        [customerId, productId, rating, comment ?? null],
      );
      return res.rows[0];
    },
  };
}

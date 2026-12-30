/**
 * Tenant-scoped parameterized PostgreSQL repository for `customer_addresses`.
 * Enforces `customer_id` scoping on every read/write/delete to prevent IDOR across customers.
 */
export function createCustomerAddressRepository() {
  return {
    async listByCustomer(client, customerId, limit) {
      const res = await client.query(
        `SELECT id, customer_id, line1, city, state, postal_code, country_code
         FROM customer_addresses
         WHERE customer_id = $1
         ORDER BY id ASC
         LIMIT $2`,
        [customerId, limit],
      );
      return res.rows;
    },

    async findByIdAndCustomer(client, addressId, customerId) {
      const res = await client.query(
        `SELECT id, customer_id, line1, city, state, postal_code, country_code
         FROM customer_addresses
         WHERE id = $1 AND customer_id = $2
         LIMIT 1`,
        [addressId, customerId],
      );
      return res.rows[0] || null;
    },

    async create(client, { customerId, line1, city, state, postalCode, countryCode }) {
      const res = await client.query(
        `INSERT INTO customer_addresses (customer_id, line1, city, state, postal_code, country_code)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, customer_id, line1, city, state, postal_code, country_code`,
        [customerId, line1, city, state ?? null, postalCode ?? null, countryCode],
      );
      return res.rows[0];
    },

    async update(client, addressId, customerId, patch) {
      const fields = [];
      const values = [addressId, customerId];

      if (patch.line1 !== undefined) {
        values.push(patch.line1);
        fields.push(`line1 = $${values.length}`);
      }
      if (patch.city !== undefined) {
        values.push(patch.city);
        fields.push(`city = $${values.length}`);
      }
      if (patch.hasState) {
        values.push(patch.state ?? null);
        fields.push(`state = $${values.length}`);
      }
      if (patch.hasPostalCode) {
        values.push(patch.postalCode ?? null);
        fields.push(`postal_code = $${values.length}`);
      }
      if (patch.countryCode !== undefined) {
        values.push(patch.countryCode);
        fields.push(`country_code = $${values.length}`);
      }

      const res = await client.query(
        `UPDATE customer_addresses
         SET ${fields.join(', ')}
         WHERE id = $1 AND customer_id = $2
         RETURNING id, customer_id, line1, city, state, postal_code, country_code`,
        values,
      );
      return res.rows[0] || null;
    },

    /**
     * Safely check whether an existing order references this address before deleting.
     * Phase 4 owns the `orders` table, so check `to_regclass` cleanly without creating it early.
     */
    async isReferencedByOrders(client, addressId) {
      const regRes = await client.query(
        `SELECT to_regclass(format('%I.orders', current_schema())) AS orders_table`,
      );
      if (!regRes.rows[0]?.orders_table) {
        return false;
      }
      const refRes = await client.query(
        `SELECT 1 FROM orders WHERE shipping_address_id = $1 LIMIT 1`,
        [addressId],
      );
      return (refRes.rowCount || 0) > 0;
    },

    async remove(client, addressId, customerId) {
      const res = await client.query(
        `DELETE FROM customer_addresses
         WHERE id = $1 AND customer_id = $2
         RETURNING id`,
        [addressId, customerId],
      );
      return res.rows[0] || null;
    },
  };
}

/**
 * Tenant-scoped parameterized PostgreSQL repository for `customers`.
 * Caller MUST execute queries inside `withTenantTransaction` so `search_path`
 * is pinned to the verified tenant schema.
 */
export function createCustomerProfileRepository() {
  return {
    async list(client, { limit, cursor, status, q }) {
      const conditions = [];
      const values = [];

      if (status) {
        values.push(status);
        conditions.push(`status = $${values.length}`);
      }
      if (q) {
        values.push(`%${q.toLowerCase()}%`);
        conditions.push(
          `(lower(email) LIKE $${values.length} OR lower(first_name) LIKE $${values.length} OR lower(COALESCE(last_name, '')) LIKE $${values.length})`,
        );
      }
      if (cursor) {
        values.push(cursor);
        conditions.push(`id > $${values.length}`);
      }

      values.push(limit + 1);
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const res = await client.query(
        `SELECT id, email, first_name, last_name, phone, status
         FROM customers
         ${whereClause}
         ORDER BY id ASC
         LIMIT $${values.length}`,
        values,
      );
      return res.rows;
    },

    async findById(client, customerId) {
      const res = await client.query(
        `SELECT id, email, first_name, last_name, phone, status
         FROM customers
         WHERE id = $1
         LIMIT 1`,
        [customerId],
      );
      return res.rows[0] || null;
    },

    async findByEmail(client, email) {
      const res = await client.query(
        `SELECT id, email
         FROM customers
         WHERE lower(email) = lower($1)
         LIMIT 1`,
        [email],
      );
      return res.rows[0] || null;
    },

    async create(client, { email, firstName, lastName, phone, status }) {
      const res = await client.query(
        `INSERT INTO customers (email, first_name, last_name, phone, status)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, email, first_name, last_name, phone, status`,
        [email, firstName, lastName ?? null, phone ?? null, status],
      );
      return res.rows[0];
    },

    async update(client, customerId, patch) {
      const fields = [];
      const values = [customerId];

      if (patch.email !== undefined) {
        values.push(patch.email);
        fields.push(`email = $${values.length}`);
      }
      if (patch.firstName !== undefined) {
        values.push(patch.firstName);
        fields.push(`first_name = $${values.length}`);
      }
      if (patch.hasLastName) {
        values.push(patch.lastName ?? null);
        fields.push(`last_name = $${values.length}`);
      }
      if (patch.hasPhone) {
        values.push(patch.phone ?? null);
        fields.push(`phone = $${values.length}`);
      }
      if (patch.status !== undefined) {
        values.push(patch.status);
        fields.push(`status = $${values.length}`);
      }

      const res = await client.query(
        `UPDATE customers
         SET ${fields.join(', ')}
         WHERE id = $1
         RETURNING id, email, first_name, last_name, phone, status`,
        values,
      );
      return res.rows[0] || null;
    },
  };
}

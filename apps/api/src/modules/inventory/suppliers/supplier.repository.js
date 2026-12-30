export function createSupplierRepository() {
  return {
    async list(client, limit) {
      const res = await client.query(
        `SELECT id, name, email, status FROM suppliers ORDER BY name ASC, id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findById(client, supplierId) {
      const res = await client.query(
        `SELECT id, name, email, status FROM suppliers WHERE id = $1 LIMIT 1`,
        [supplierId],
      );
      return res.rows[0] || null;
    },
    async create(client, { name, email, status }) {
      const res = await client.query(
        `INSERT INTO suppliers (name, email, status)
         VALUES ($1, $2, $3)
         RETURNING id, name, email, status`,
        [name, email ?? null, status],
      );
      return res.rows[0];
    },
    async update(client, supplierId, patch) {
      const fields = [];
      const values = [supplierId];
      if (patch.name !== undefined) {
        values.push(patch.name);
        fields.push(`name = $${values.length}`);
      }
      if (patch.hasEmail) {
        values.push(patch.email ?? null);
        fields.push(`email = $${values.length}`);
      }
      if (patch.status !== undefined) {
        values.push(patch.status);
        fields.push(`status = $${values.length}`);
      }
      const res = await client.query(
        `UPDATE suppliers SET ${fields.join(', ')} WHERE id = $1 RETURNING id, name, email, status`,
        values,
      );
      return res.rows[0] || null;
    },
  };
}

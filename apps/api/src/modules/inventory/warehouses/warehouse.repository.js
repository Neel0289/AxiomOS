export function createWarehouseRepository() {
  return {
    async list(client, limit) {
      const res = await client.query(
        `SELECT id, name, code, address FROM warehouses ORDER BY name ASC, id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findById(client, warehouseId) {
      const res = await client.query(
        `SELECT id, name, code, address FROM warehouses WHERE id = $1 LIMIT 1`,
        [warehouseId],
      );
      return res.rows[0] || null;
    },
    async findByCode(client, code) {
      const res = await client.query(
        `SELECT id, code FROM warehouses WHERE upper(code) = upper($1) LIMIT 1`,
        [code],
      );
      return res.rows[0] || null;
    },
    async create(client, { name, code, address }) {
      const res = await client.query(
        `INSERT INTO warehouses (name, code, address)
         VALUES ($1, $2, $3)
         RETURNING id, name, code, address`,
        [name, code, address],
      );
      return res.rows[0];
    },
    async update(client, warehouseId, patch) {
      const fields = [];
      const values = [warehouseId];
      if (patch.name !== undefined) {
        values.push(patch.name);
        fields.push(`name = $${values.length}`);
      }
      if (patch.code !== undefined) {
        values.push(patch.code);
        fields.push(`code = $${values.length}`);
      }
      if (patch.address !== undefined) {
        values.push(patch.address);
        fields.push(`address = $${values.length}`);
      }
      const res = await client.query(
        `UPDATE warehouses SET ${fields.join(', ')} WHERE id = $1 RETURNING id, name, code, address`,
        values,
      );
      return res.rows[0] || null;
    },
  };
}

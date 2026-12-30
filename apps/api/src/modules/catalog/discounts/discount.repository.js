export function createDiscountRepository() {
  return {
    async list(client, limit) {
      const res = await client.query(
        `SELECT id, code, type, value, starts_at, ends_at
         FROM discounts
         ORDER BY code ASC
         LIMIT $1`,
        [limit],
      );
      return res.rows;
    },

    async findById(client, discountId) {
      const res = await client.query(
        `SELECT id, code, type, value, starts_at, ends_at
         FROM discounts
         WHERE id = $1
         LIMIT 1`,
        [discountId],
      );
      return res.rows[0] || null;
    },

    async findByCode(client, code) {
      const res = await client.query(
        `SELECT id, code FROM discounts WHERE upper(code) = upper($1) LIMIT 1`,
        [code],
      );
      return res.rows[0] || null;
    },

    async create(client, { code, type, value, startsAt, endsAt }) {
      const res = await client.query(
        `INSERT INTO discounts (code, type, value, starts_at, ends_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, code, type, value, starts_at, ends_at`,
        [code, type, value, startsAt ?? null, endsAt ?? null],
      );
      return res.rows[0];
    },

    async update(client, discountId, patch) {
      const fields = [];
      const values = [discountId];
      if (patch.code !== undefined) {
        values.push(patch.code);
        fields.push(`code = $${values.length}`);
      }
      if (patch.type !== undefined) {
        values.push(patch.type);
        fields.push(`type = $${values.length}`);
      }
      if (patch.value !== undefined) {
        values.push(patch.value);
        fields.push(`value = $${values.length}`);
      }
      if (patch.hasStartsAt) {
        values.push(patch.startsAt ?? null);
        fields.push(`starts_at = $${values.length}`);
      }
      if (patch.hasEndsAt) {
        values.push(patch.endsAt ?? null);
        fields.push(`ends_at = $${values.length}`);
      }
      const res = await client.query(
        `UPDATE discounts
         SET ${fields.join(', ')}
         WHERE id = $1
         RETURNING id, code, type, value, starts_at, ends_at`,
        values,
      );
      return res.rows[0] || null;
    },
  };
}

export function createCategoryRepository() {
  return {
    async list(client, limit) {
      const res = await client.query(
        `SELECT id, parent_id, name, slug
         FROM categories
         ORDER BY name ASC, id ASC
         LIMIT $1`,
        [limit],
      );
      return res.rows;
    },

    async findById(client, categoryId) {
      const res = await client.query(
        `SELECT id, parent_id, name, slug FROM categories WHERE id = $1 LIMIT 1`,
        [categoryId],
      );
      return res.rows[0] || null;
    },

    async findBySlug(client, slug) {
      const res = await client.query(
        `SELECT id, slug FROM categories WHERE lower(slug) = lower($1) LIMIT 1`,
        [slug],
      );
      return res.rows[0] || null;
    },

    async create(client, { parentId, name, slug }) {
      const res = await client.query(
        `INSERT INTO categories (parent_id, name, slug)
         VALUES ($1, $2, $3)
         RETURNING id, parent_id, name, slug`,
        [parentId ?? null, name, slug],
      );
      return res.rows[0];
    },

    async update(client, categoryId, patch) {
      const fields = [];
      const values = [categoryId];
      if (patch.hasParentId) {
        values.push(patch.parentId ?? null);
        fields.push(`parent_id = $${values.length}`);
      }
      if (patch.name !== undefined) {
        values.push(patch.name);
        fields.push(`name = $${values.length}`);
      }
      if (patch.slug !== undefined) {
        values.push(patch.slug);
        fields.push(`slug = $${values.length}`);
      }
      const res = await client.query(
        `UPDATE categories
         SET ${fields.join(', ')}
         WHERE id = $1
         RETURNING id, parent_id, name, slug`,
        values,
      );
      return res.rows[0] || null;
    },
  };
}

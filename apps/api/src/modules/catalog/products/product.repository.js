export function createProductRepository() {
  return {
    async list(client, { limit, cursor, categoryId, productType, status, q, sort }) {
      const conditions = [];
      const values = [];

      if (categoryId) {
        values.push(categoryId);
        conditions.push(`p.category_id = $${values.length}`);
      }
      if (productType) {
        values.push(productType);
        conditions.push(`p.product_type = $${values.length}`);
      }
      if (status) {
        values.push(status);
        conditions.push(`p.status = $${values.length}`);
      }
      if (q) {
        values.push(`%${q.toLowerCase()}%`);
        conditions.push(
          `(lower(p.name) LIKE $${values.length} OR lower(p.sku) LIKE $${values.length} OR lower(COALESCE(p.description, '')) LIKE $${values.length})`,
        );
      }
      if (cursor) {
        values.push(cursor);
        conditions.push(`p.id > $${values.length}`);
      }

      const orderBy =
        sort === 'name_asc'
          ? 'lower(p.name) ASC, p.id ASC'
          : sort === 'name_desc'
            ? 'lower(p.name) DESC, p.id ASC'
            : 'p.id ASC';

      values.push(limit + 1);
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const res = await client.query(
        `SELECT p.id, p.category_id, c.name AS category_name, p.sku, p.name, p.status,
                p.description, p.product_type
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         ${whereClause}
         ORDER BY ${orderBy}
         LIMIT $${values.length}`,
        values,
      );
      return res.rows;
    },

    async findById(client, productId) {
      const res = await client.query(
        `SELECT p.id, p.category_id, c.name AS category_name, p.sku, p.name, p.status,
                p.description, p.product_type
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         WHERE p.id = $1
         LIMIT 1`,
        [productId],
      );
      return res.rows[0] || null;
    },

    async findBySku(client, sku) {
      const res = await client.query(
        `SELECT id, sku FROM products WHERE upper(sku) = upper($1) LIMIT 1`,
        [sku],
      );
      return res.rows[0] || null;
    },

    async create(client, { categoryId, sku, name, productType, status, description }) {
      const res = await client.query(
        `INSERT INTO products (category_id, sku, name, product_type, status, description)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, category_id, sku, name, status, description, product_type`,
        [categoryId ?? null, sku, name, productType, status, description ?? null],
      );
      return res.rows[0];
    },

    async update(client, productId, patch) {
      const fields = [];
      const values = [productId];
      if (patch.hasCategoryId) {
        values.push(patch.categoryId ?? null);
        fields.push(`category_id = $${values.length}`);
      }
      if (patch.sku !== undefined) {
        values.push(patch.sku);
        fields.push(`sku = $${values.length}`);
      }
      if (patch.name !== undefined) {
        values.push(patch.name);
        fields.push(`name = $${values.length}`);
      }
      if (patch.productType !== undefined) {
        values.push(patch.productType);
        fields.push(`product_type = $${values.length}`);
      }
      if (patch.status !== undefined) {
        values.push(patch.status);
        fields.push(`status = $${values.length}`);
      }
      if (patch.hasDescription) {
        values.push(patch.description ?? null);
        fields.push(`description = $${values.length}`);
      }
      const res = await client.query(
        `UPDATE products
         SET ${fields.join(', ')}
         WHERE id = $1
         RETURNING id, category_id, sku, name, status, description, product_type`,
        values,
      );
      return res.rows[0] || null;
    },

    async listVariantsByProductIds(client, productIds) {
      if (productIds.length === 0) return [];
      const res = await client.query(
        `SELECT v.id, v.product_id, v.sku, v.attributes, v.price, v.currency,
                ep.amount AS effective_amount, ep.currency AS effective_currency, ep.effective_from
         FROM product_variants v
         LEFT JOIN LATERAL (
           SELECT pp.amount, pp.currency, pp.effective_from
           FROM product_prices pp
           WHERE pp.variant_id = v.id AND pp.effective_from <= now()
           ORDER BY pp.effective_from DESC
           LIMIT 1
         ) ep ON true
         WHERE v.product_id = ANY($1::uuid[])
         ORDER BY v.sku ASC`,
        [productIds],
      );
      return res.rows;
    },

    async findVariantByIdAndProductForUpdate(client, variantId, productId) {
      const res = await client.query(
        `SELECT id, product_id, sku, attributes, price, currency
         FROM product_variants
         WHERE id = $1 AND product_id = $2
         FOR UPDATE`,
        [variantId, productId],
      );
      return res.rows[0] || null;
    },

    async findVariantBySku(client, sku) {
      const res = await client.query(
        `SELECT id, sku FROM product_variants WHERE upper(sku) = upper($1) LIMIT 1`,
        [sku],
      );
      return res.rows[0] || null;
    },

    async createVariant(client, { productId, sku, attributes, price, currency }) {
      const res = await client.query(
        `INSERT INTO product_variants (product_id, sku, attributes, price, currency)
         VALUES ($1, $2, $3::jsonb, $4, $5)
         RETURNING id, product_id, sku, attributes, price, currency`,
        [productId, sku, JSON.stringify(attributes), price, currency],
      );
      return res.rows[0];
    },

    async updateVariant(client, variantId, productId, patch) {
      const fields = [];
      const values = [variantId, productId];
      if (patch.sku !== undefined) {
        values.push(patch.sku);
        fields.push(`sku = $${values.length}`);
      }
      if (patch.attributes !== undefined) {
        values.push(JSON.stringify(patch.attributes));
        fields.push(`attributes = $${values.length}::jsonb`);
      }
      if (patch.price !== undefined) {
        values.push(patch.price);
        fields.push(`price = $${values.length}`);
      }
      if (patch.currency !== undefined) {
        values.push(patch.currency);
        fields.push(`currency = $${values.length}`);
      }
      const res = await client.query(
        `UPDATE product_variants
         SET ${fields.join(', ')}
         WHERE id = $1 AND product_id = $2
         RETURNING id, product_id, sku, attributes, price, currency`,
        values,
      );
      return res.rows[0] || null;
    },

    async listPriceHistoryByVariantIds(client, variantIds) {
      if (variantIds.length === 0) return [];
      const res = await client.query(
        `SELECT id, variant_id, amount, currency, effective_from
         FROM product_prices
         WHERE variant_id = ANY($1::uuid[])
         ORDER BY effective_from DESC`,
        [variantIds],
      );
      return res.rows;
    },

    async findPriceAtTimestamp(client, variantId, effectiveFrom) {
      const res = await client.query(
        `SELECT id FROM product_prices
         WHERE variant_id = $1 AND effective_from = $2::timestamptz
         LIMIT 1`,
        [variantId, effectiveFrom],
      );
      return res.rows[0] || null;
    },

    async insertPriceHistory(client, { variantId, amount, currency, effectiveFrom }) {
      const res = await client.query(
        `INSERT INTO product_prices (variant_id, amount, currency, effective_from)
         VALUES ($1, $2, $3, $4::timestamptz)
         RETURNING id, variant_id, amount, currency, effective_from`,
        [variantId, amount, currency, effectiveFrom],
      );
      return res.rows[0];
    },

    async findLatestEffectivePrice(client, variantId) {
      const res = await client.query(
        `SELECT id, variant_id, amount, currency, effective_from
         FROM product_prices
         WHERE variant_id = $1 AND effective_from <= now()
         ORDER BY effective_from DESC
         LIMIT 1`,
        [variantId],
      );
      return res.rows[0] || null;
    },
  };
}

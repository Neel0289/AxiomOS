/**
 * Repository for `platform.tenants` (and creator membership insert during provisioning).
 */
export function createTenantRepository(pool) {
  return {
    async listAccessibleTenants(userId, limit, client = pool) {
      const res = await client.query(
        `SELECT t.id, t.slug, t.schema_name, t.business_name, t.status, t.created_at,
                m.id AS membership_id, m.role_id, m.status AS membership_status, m.joined_at
         FROM platform.tenants t
         JOIN platform.memberships m ON m.tenant_id = t.id
         WHERE m.user_id = $1 AND m.status = 'active'
         ORDER BY t.created_at DESC
         LIMIT $2`,
        [userId, limit],
      );
      return res.rows;
    },

    async findById(tenantId, client = pool) {
      const res = await client.query(
        `SELECT id, slug, schema_name, business_name, status, created_at
         FROM platform.tenants
         WHERE id = $1
         LIMIT 1`,
        [tenantId],
      );
      return res.rows[0] || null;
    },

    async findBySlug(slug, client = pool) {
      const res = await client.query(
        `SELECT id, slug FROM platform.tenants WHERE slug = $1 LIMIT 1`,
        [slug],
      );
      return res.rows[0] || null;
    },

    async createTenant({ id, slug, schemaName, businessName, status = 'provisioning' }, client) {
      const res = await client.query(
        `INSERT INTO platform.tenants (id, slug, schema_name, business_name, status)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, slug, schema_name, business_name, status, created_at`,
        [id, slug, schemaName, businessName, status],
      );
      return res.rows[0];
    },

    async createInitialMembership({ tenantId, userId }, client) {
      const res = await client.query(
        `INSERT INTO platform.memberships (tenant_id, user_id, role_id, status)
         VALUES ($1, $2, NULL, 'active')
         RETURNING id, tenant_id, user_id, role_id, status, joined_at`,
        [tenantId, userId],
      );
      return res.rows[0];
    },

    async updateTenantDetails({ tenantId, businessName, slug }, client = pool) {
      const fields = [];
      const values = [tenantId];
      if (businessName !== undefined) {
        values.push(businessName);
        fields.push(`business_name = $${values.length}`);
      }
      if (slug !== undefined) {
        values.push(slug);
        fields.push(`slug = $${values.length}`);
      }
      const res = await client.query(
        `UPDATE platform.tenants
         SET ${fields.join(', ')}
         WHERE id = $1
         RETURNING id, slug, schema_name, business_name, status, created_at`,
        values,
      );
      return res.rows[0] || null;
    },

    async updateTenantStatus({ tenantId, status }, client = pool) {
      const res = await client.query(
        `UPDATE platform.tenants
         SET status = $2
         WHERE id = $1
         RETURNING id, slug, schema_name, business_name, status, created_at`,
        [tenantId, status],
      );
      return res.rows[0] || null;
    },
  };
}

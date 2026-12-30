/**
 * Repository for `platform.api_keys`.
 */
export function createApiKeyRepository(pool) {
  return {
    async listByTenant(tenantId, limit, client = pool) {
      const res = await client.query(
        `SELECT id, tenant_id, created_by, scopes, revoked_at
         FROM platform.api_keys
         WHERE tenant_id = $1
         ORDER BY id DESC
         LIMIT $2`,
        [tenantId, limit],
      );
      return res.rows;
    },

    async createApiKey({ tenantId, createdBy, keyHash, scopes }, client = pool) {
      const res = await client.query(
        `INSERT INTO platform.api_keys (tenant_id, created_by, key_hash, scopes)
         VALUES ($1, $2, $3, $4::jsonb)
         RETURNING id, tenant_id, created_by, scopes, revoked_at`,
        [tenantId, createdBy, keyHash, JSON.stringify(scopes)],
      );
      return res.rows[0];
    },

    async revokeApiKey(keyId, tenantId, client = pool) {
      const res = await client.query(
        `UPDATE platform.api_keys
         SET revoked_at = COALESCE(revoked_at, now())
         WHERE id = $1 AND tenant_id = $2
         RETURNING id, tenant_id, created_by, scopes, revoked_at`,
        [keyId, tenantId],
      );
      return res.rows[0] || null;
    },
  };
}

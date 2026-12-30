/**
 * Public API key metadata representation — NEVER exposes `key_hash`.
 */
export function toApiKeyMetadataDto(row) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    created_by: row.created_by,
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
    revoked_at: row.revoked_at ?? null,
    active: row.revoked_at === null,
  };
}

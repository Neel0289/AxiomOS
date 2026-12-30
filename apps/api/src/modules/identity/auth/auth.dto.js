/**
 * Public user representation — never includes `password_hash`.
 */
export function toUserDto(row) {
  return {
    id: row.id,
    email: row.email,
    email_verified_at: row.email_verified_at ?? null,
    status: row.status,
    created_at: row.created_at,
  };
}

export function toMembershipSummaryDto(row) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    tenant_slug: row.tenant_slug,
    business_name: row.business_name,
    tenant_status: row.tenant_status,
    role_id: row.role_id ?? null,
    role_name: row.role_name ?? null,
    status: row.status,
    joined_at: row.joined_at,
  };
}

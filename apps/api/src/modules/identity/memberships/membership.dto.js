export function toMembershipDto(row) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    email: row.email ?? undefined,
    user_status: row.user_status ?? undefined,
    role_id: row.role_id ?? null,
    role_name: row.role_name ?? null,
    status: row.status,
    joined_at: row.joined_at,
  };
}

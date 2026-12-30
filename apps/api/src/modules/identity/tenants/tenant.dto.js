export function toTenantDto(row) {
  return {
    id: row.id,
    slug: row.slug,
    business_name: row.business_name,
    status: row.status,
    created_at: row.created_at,
  };
}

export function toSupplierDto(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email ?? null,
    status: row.status,
  };
}

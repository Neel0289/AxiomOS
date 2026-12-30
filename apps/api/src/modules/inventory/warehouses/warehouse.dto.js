export function toWarehouseDto(row) {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    address: row.address,
  };
}

/**
 * Public customer profile representation.
 * Explicitly allowlists fields from the handbook `customers` table.
 */
export function toCustomerDto(row) {
  return {
    id: row.id,
    email: row.email,
    first_name: row.first_name,
    last_name: row.last_name ?? null,
    phone: row.phone ?? null,
    status: row.status,
  };
}

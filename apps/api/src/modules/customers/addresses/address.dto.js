/**
 * Public customer address representation.
 * Explicitly allowlists fields from the handbook `customer_addresses` table.
 */
export function toAddressDto(row) {
  return {
    id: row.id,
    customer_id: row.customer_id,
    line1: row.line1,
    city: row.city,
    state: row.state ?? null,
    postal_code: row.postal_code ?? null,
    country_code: typeof row.country_code === 'string' ? row.country_code.trim() : row.country_code,
  };
}

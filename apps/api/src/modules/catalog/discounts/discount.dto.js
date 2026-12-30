import { formatDecimalMoney } from '@axiom/contracts';

export function toDiscountDto(row) {
  return {
    id: row.id,
    code: row.code,
    type: row.type,
    value: formatDecimalMoney(row.value),
    starts_at: row.starts_at ?? null,
    ends_at: row.ends_at ?? null,
  };
}

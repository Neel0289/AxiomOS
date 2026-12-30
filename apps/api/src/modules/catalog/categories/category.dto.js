export function toCategoryDto(row) {
  return {
    id: row.id,
    parent_id: row.parent_id ?? null,
    name: row.name,
    slug: row.slug,
  };
}

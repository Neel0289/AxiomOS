export function toReviewDto(row) {
  return {
    id: row.id,
    customer_id: row.customer_id,
    product_id: row.product_id,
    rating: row.rating,
    comment: row.comment ?? null,
  };
}

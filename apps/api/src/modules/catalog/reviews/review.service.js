import { BusinessRuleError, ConflictError, NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toReviewDto } from './review.dto.js';

export function createReviewService({
  pool,
  reviewRepo,
  productRepo,
  customerRepo,
  auditRecorder,
}) {
  return {
    /** AX-044: List product reviews */
    async listReviews({ tenant, productId, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const product = await productRepo.findById(client, productId);
        if (!product) {
          throw new NotFoundError('Product not found');
        }
        return reviewRepo.listByProduct(client, productId, limit);
      });
      return rows.map(toReviewDto);
    },

    /** AX-045: Submit product review */
    async createReview({ tenant, auth, requestId, productId, body }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const product = await productRepo.findById(client, productId);
        if (!product) {
          throw new NotFoundError('Product not found');
        }
        const customer = await customerRepo.findById(client, body.customer_id);
        if (!customer) {
          throw new BusinessRuleError('Customer not found in this tenant');
        }
        const existing = await reviewRepo.findByCustomerAndProduct(
          client,
          body.customer_id,
          productId,
        );
        if (existing) {
          throw new ConflictError('Customer has already reviewed this product');
        }
        return reviewRepo.create(client, {
          customerId: body.customer_id,
          productId,
          rating: body.rating,
          comment: body.comment ?? null,
        });
      });

      auditRecorder?.record?.({
        action: 'review.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'review',
        resource_id: created.id,
        request_id: requestId,
      });
      return toReviewDto(created);
    },
  };
}

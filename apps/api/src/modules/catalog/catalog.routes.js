import { Router } from 'express';
import { ProvisionalPermissions, paginationQuerySchema } from '@axiom/contracts';
import { requireTenantPermission } from '../../middleware/authorize.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  categoryIdParamSchema,
  createCategorySchema,
  updateCategorySchema,
} from './categories/category.schema.js';
import {
  createProductSchema,
  createVariantSchema,
  listProductsQuerySchema,
  productIdParamSchema,
  productVariantParamsSchema,
  scheduleVariantPriceSchema,
  updateProductSchema,
  updateVariantSchema,
} from './products/product.schema.js';
import {
  createDiscountSchema,
  discountIdParamSchema,
  updateDiscountSchema,
} from './discounts/discount.schema.js';
import { createReviewSchema } from './reviews/review.schema.js';

/**
 * Mounts all 15 Phase 3 Catalog endpoints (AX-034 through AX-048) under `/api/v1`.
 * Public read routes (AX-034, AX-037, AX-039, AX-044) require verified active tenant context
 * via `resolvePublicTenant` (`X-Tenant-ID`). Write & discount routes require authentication + membership.
 */
export function createCatalogRouter({
  authenticate,
  resolveTenant,
  resolvePublicTenant,
  controllers,
}) {
  const router = Router();
  const { category, product, discount, review } = controllers;

  // --- Categories (AX-034 to AX-036) ---
  router.get(
    '/categories',
    resolvePublicTenant,
    validateRequest({ query: paginationQuerySchema }),
    category.list,
  );
  router.post(
    '/categories',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CATALOG_WRITE),
    validateRequest({ body: createCategorySchema }),
    category.create,
  );
  router.patch(
    '/categories/:categoryId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CATALOG_WRITE),
    validateRequest({ params: categoryIdParamSchema, body: updateCategorySchema }),
    category.update,
  );

  // --- Products, Variants & Price History (AX-037 to AX-043) ---
  router.get(
    '/products',
    resolvePublicTenant,
    validateRequest({ query: listProductsQuerySchema }),
    product.list,
  );
  router.post(
    '/products',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CATALOG_WRITE),
    validateRequest({ body: createProductSchema }),
    product.create,
  );
  router.get(
    '/products/:productId',
    resolvePublicTenant,
    validateRequest({ params: productIdParamSchema }),
    product.getById,
  );
  router.patch(
    '/products/:productId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CATALOG_WRITE),
    validateRequest({ params: productIdParamSchema, body: updateProductSchema }),
    product.update,
  );
  router.post(
    '/products/:productId/variants',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CATALOG_WRITE),
    validateRequest({ params: productIdParamSchema, body: createVariantSchema }),
    product.createVariant,
  );
  router.patch(
    '/products/:productId/variants/:variantId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CATALOG_WRITE),
    validateRequest({ params: productVariantParamsSchema, body: updateVariantSchema }),
    product.updateVariant,
  );
  router.post(
    '/products/:productId/variants/:variantId/prices',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CATALOG_WRITE),
    validateRequest({ params: productVariantParamsSchema, body: scheduleVariantPriceSchema }),
    product.schedulePrice,
  );

  // --- Reviews (AX-044 to AX-045) ---
  router.get(
    '/products/:productId/reviews',
    resolvePublicTenant,
    validateRequest({ params: productIdParamSchema, query: paginationQuerySchema }),
    review.list,
  );
  router.post(
    '/products/:productId/reviews',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.REVIEWS_WRITE),
    validateRequest({ params: productIdParamSchema, body: createReviewSchema }),
    review.create,
  );

  // --- Discounts (AX-046 to AX-048) ---
  router.post(
    '/discounts',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.DISCOUNTS_WRITE),
    validateRequest({ body: createDiscountSchema }),
    discount.create,
  );
  router.get(
    '/discounts',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.DISCOUNTS_READ),
    validateRequest({ query: paginationQuerySchema }),
    discount.list,
  );
  router.patch(
    '/discounts/:discountId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.DISCOUNTS_WRITE),
    validateRequest({ params: discountIdParamSchema, body: updateDiscountSchema }),
    discount.update,
  );

  return router;
}

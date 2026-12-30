import { Router } from 'express';
import { ProvisionalPermissions, paginationQuerySchema } from '@axiom/contracts';
import { requireTenantPermission } from '../../middleware/authorize.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { orderIdParamSchema } from '../orders/orders/order.schema.js';
import {
  createPaymentIntentSchema,
  createRefundSchema,
  paymentIdParamSchema,
  paymentIntentIdParamSchema,
  refundIdParamSchema,
  settlementIdParamSchema,
  webhookEventBodySchema,
  webhookProviderParamSchema,
} from './payments.schema.js';

/**
 * Mounts all 10 Phase 6 Payments endpoints (AX-080 through AX-089) under `/api/v1`.
 */
export function createPaymentsRouter({
  authenticate,
  resolveTenant,
  resolvePublicTenant,
  controller,
}) {
  const router = Router();

  router.post(
    '/orders/:orderId/payment-intents',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.PAYMENTS_WRITE),
    validateRequest({ params: orderIdParamSchema, body: createPaymentIntentSchema }),
    controller.createIntent,
  );
  router.get(
    '/payment-intents/:intentId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.PAYMENTS_READ),
    validateRequest({ params: paymentIntentIdParamSchema }),
    controller.getIntent,
  );
  router.get(
    '/payments',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.PAYMENTS_READ),
    validateRequest({ query: paginationQuerySchema }),
    controller.listPayments,
  );
  router.get(
    '/payments/:paymentId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.PAYMENTS_READ),
    validateRequest({ params: paymentIdParamSchema }),
    controller.getPayment,
  );
  router.post(
    '/payments/:paymentId/refunds',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.REFUNDS_WRITE),
    validateRequest({ params: paymentIdParamSchema, body: createRefundSchema }),
    controller.createRefund,
  );
  router.get(
    '/refunds/:refundId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.PAYMENTS_READ),
    validateRequest({ params: refundIdParamSchema }),
    controller.getRefund,
  );
  // Incoming signed webhook — verified over exact raw request body bytes (no JWT!)
  router.post(
    '/webhooks/payments/:provider',
    resolvePublicTenant,
    validateRequest({ params: webhookProviderParamSchema, body: webhookEventBodySchema }),
    controller.handleWebhook,
  );
  router.get(
    '/payments/:paymentId/disputes',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.PAYMENTS_READ),
    validateRequest({ params: paymentIdParamSchema }),
    controller.listDisputes,
  );
  router.get(
    '/settlements',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.SETTLEMENTS_READ),
    validateRequest({ query: paginationQuerySchema }),
    controller.listSettlements,
  );
  router.get(
    '/settlements/:settlementId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.SETTLEMENTS_READ),
    validateRequest({ params: settlementIdParamSchema }),
    controller.getSettlement,
  );

  return router;
}

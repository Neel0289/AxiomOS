import { Router } from 'express';
import { ProvisionalPermissions } from '@axiom/contracts';
import { requireTenantPermission } from '../../middleware/authorize.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  addCartItemSchema,
  cartIdParamSchema,
  cartItemParamsSchema,
  checkoutCartSchema,
  createCartSchema,
  updateCartItemSchema,
} from './carts/cart.schema.js';
import { listOrdersQuerySchema, orderIdParamSchema } from './orders/order.schema.js';
import {
  createShipmentSchema,
  shipmentIdParamSchema,
  updateShipmentSchema,
} from './shipments/shipment.schema.js';
import {
  createReturnSchema,
  decideReturnSchema,
  returnIdParamSchema,
} from './returns/return.schema.js';

/**
 * Mounts all 15 Phase 4 Orders endpoints (AX-049 through AX-063) under `/api/v1`.
 */
export function createOrdersRouter({ authenticate, resolveTenant, controllers }) {
  const router = Router();
  const { cart, order, shipment, ret } = controllers;

  // --- Carts & Checkout (AX-049 to AX-054) ---
  router.post(
    '/carts',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CARTS_WRITE),
    validateRequest({ body: createCartSchema }),
    cart.create,
  );
  router.get(
    '/carts/:cartId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CARTS_WRITE),
    validateRequest({ params: cartIdParamSchema }),
    cart.getById,
  );
  router.post(
    '/carts/:cartId/items',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CARTS_WRITE),
    validateRequest({ params: cartIdParamSchema, body: addCartItemSchema }),
    cart.addItem,
  );
  router.patch(
    '/carts/:cartId/items/:itemId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CARTS_WRITE),
    validateRequest({ params: cartItemParamsSchema, body: updateCartItemSchema }),
    cart.updateItem,
  );
  router.delete(
    '/carts/:cartId/items/:itemId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CARTS_WRITE),
    validateRequest({ params: cartItemParamsSchema }),
    cart.removeItem,
  );
  router.post(
    '/carts/:cartId/checkout',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.ORDERS_WRITE),
    validateRequest({ params: cartIdParamSchema, body: checkoutCartSchema }),
    cart.checkout,
  );

  // --- Orders (AX-055 to AX-057) ---
  router.get(
    '/orders',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.ORDERS_READ),
    validateRequest({ query: listOrdersQuerySchema }),
    order.list,
  );
  router.get(
    '/orders/:orderId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.ORDERS_READ),
    validateRequest({ params: orderIdParamSchema }),
    order.getById,
  );
  router.post(
    '/orders/:orderId/cancel',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.ORDERS_WRITE),
    validateRequest({ params: orderIdParamSchema }),
    order.cancel,
  );

  // --- Shipments (AX-058 to AX-060) ---
  router.post(
    '/orders/:orderId/shipments',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.SHIPMENTS_WRITE),
    validateRequest({ params: orderIdParamSchema, body: createShipmentSchema }),
    shipment.create,
  );
  router.patch(
    '/shipments/:shipmentId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.SHIPMENTS_WRITE),
    validateRequest({ params: shipmentIdParamSchema, body: updateShipmentSchema }),
    shipment.update,
  );
  router.get(
    '/orders/:orderId/shipments',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.SHIPMENTS_READ),
    validateRequest({ params: orderIdParamSchema }),
    shipment.listByOrder,
  );

  // --- Returns (AX-061 to AX-063) ---
  router.post(
    '/orders/:orderId/returns',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.RETURNS_WRITE),
    validateRequest({ params: orderIdParamSchema, body: createReturnSchema }),
    ret.create,
  );
  router.get(
    '/returns/:returnId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.RETURNS_READ),
    validateRequest({ params: returnIdParamSchema }),
    ret.getById,
  );
  router.post(
    '/returns/:returnId/decision',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.RETURNS_DECIDE),
    validateRequest({ params: returnIdParamSchema, body: decideReturnSchema }),
    ret.decide,
  );

  return router;
}

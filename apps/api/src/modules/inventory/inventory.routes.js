import { Router } from 'express';
import { ProvisionalPermissions, paginationQuerySchema } from '@axiom/contracts';
import { requireTenantPermission } from '../../middleware/authorize.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  createWarehouseSchema,
  updateWarehouseSchema,
  warehouseIdParamSchema,
} from './warehouses/warehouse.schema.js';
import {
  adjustmentIdParamSchema,
  approveAdjustmentSchema,
  createAdjustmentSchema,
  inventoryItemIdParamSchema,
  listInventoryQuerySchema,
} from './stock/stock.schema.js';
import {
  createSupplierSchema,
  supplierIdParamSchema,
  updateSupplierSchema,
} from './suppliers/supplier.schema.js';
import {
  createGoodsReceiptSchema,
  createPurchaseOrderSchema,
  listPurchaseOrdersQuerySchema,
  purchaseOrderIdParamSchema,
} from './purchase-orders/purchase-order.schema.js';

/**
 * Mounts all 16 Phase 5 Inventory endpoints (AX-064 through AX-079) under `/api/v1`.
 */
export function createInventoryRouter({ authenticate, resolveTenant, controllers }) {
  const router = Router();
  const { warehouse, stock, supplier, purchaseOrder } = controllers;

  // --- Warehouses (AX-064 to AX-066) ---
  router.get(
    '/warehouses',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.WAREHOUSES_READ),
    validateRequest({ query: paginationQuerySchema }),
    warehouse.list,
  );
  router.post(
    '/warehouses',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.WAREHOUSES_WRITE),
    validateRequest({ body: createWarehouseSchema }),
    warehouse.create,
  );
  router.patch(
    '/warehouses/:warehouseId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.WAREHOUSES_WRITE),
    validateRequest({ params: warehouseIdParamSchema, body: updateWarehouseSchema }),
    warehouse.update,
  );

  // --- Stock, Movements, Adjustments & Reservations (AX-067 to AX-071) ---
  router.get(
    '/inventory',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.INVENTORY_READ),
    validateRequest({ query: listInventoryQuerySchema }),
    stock.listInventory,
  );
  router.get(
    '/inventory/:inventoryItemId/movements',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.INVENTORY_READ),
    validateRequest({ params: inventoryItemIdParamSchema, query: paginationQuerySchema }),
    stock.listMovements,
  );
  router.post(
    '/inventory/:inventoryItemId/adjustments',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.INVENTORY_ADJUST),
    validateRequest({ params: inventoryItemIdParamSchema, body: createAdjustmentSchema }),
    stock.requestAdjustment,
  );
  router.post(
    '/inventory/adjustments/:adjustmentId/approve',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.INVENTORY_ADJUST_APPROVE),
    validateRequest({ params: adjustmentIdParamSchema, body: approveAdjustmentSchema }),
    stock.approveAdjustment,
  );
  router.get(
    '/inventory/:inventoryItemId/reservations',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.INVENTORY_READ),
    validateRequest({ params: inventoryItemIdParamSchema, query: paginationQuerySchema }),
    stock.listReservations,
  );

  // --- Suppliers (AX-072 to AX-074) ---
  router.get(
    '/suppliers',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.SUPPLIERS_READ),
    validateRequest({ query: paginationQuerySchema }),
    supplier.list,
  );
  router.post(
    '/suppliers',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.SUPPLIERS_WRITE),
    validateRequest({ body: createSupplierSchema }),
    supplier.create,
  );
  router.patch(
    '/suppliers/:supplierId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.SUPPLIERS_WRITE),
    validateRequest({ params: supplierIdParamSchema, body: updateSupplierSchema }),
    supplier.update,
  );

  // --- Purchase Orders & Goods Receipts (AX-075 to AX-079) ---
  router.post(
    '/purchase-orders',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.PURCHASE_ORDERS_WRITE),
    validateRequest({ body: createPurchaseOrderSchema }),
    purchaseOrder.create,
  );
  router.get(
    '/purchase-orders',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.PURCHASE_ORDERS_READ),
    validateRequest({ query: listPurchaseOrdersQuerySchema }),
    purchaseOrder.list,
  );
  router.get(
    '/purchase-orders/:purchaseOrderId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.PURCHASE_ORDERS_READ),
    validateRequest({ params: purchaseOrderIdParamSchema }),
    purchaseOrder.getById,
  );
  router.post(
    '/purchase-orders/:purchaseOrderId/submit',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.PURCHASE_ORDERS_WRITE),
    validateRequest({ params: purchaseOrderIdParamSchema }),
    purchaseOrder.submit,
  );
  router.post(
    '/purchase-orders/:purchaseOrderId/goods-receipts',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.PURCHASE_ORDERS_WRITE),
    validateRequest({ params: purchaseOrderIdParamSchema, body: createGoodsReceiptSchema }),
    purchaseOrder.receiveGoods,
  );

  return router;
}

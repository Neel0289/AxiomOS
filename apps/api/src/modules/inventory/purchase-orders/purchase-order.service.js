import { BusinessRuleError, ConflictError, ErrorCodes, NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toGoodsReceiptDto, toPurchaseOrderDto } from './purchase-order.dto.js';

export function createPurchaseOrderService({
  pool,
  poRepo,
  supplierRepo,
  warehouseRepo,
  stockRepo,
  auditRecorder,
}) {
  return {
    /** AX-075: Create purchase order and lines */
    async createPurchaseOrder({ tenant, auth, requestId, supplier_id, warehouse_id, items }) {
      const dto = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const supplier = await supplierRepo.findById(client, supplier_id);
        if (!supplier || supplier.status !== 'active') {
          throw new BusinessRuleError('Active supplier not found in this tenant');
        }
        const warehouse = await warehouseRepo.findById(client, warehouse_id);
        if (!warehouse) {
          throw new BusinessRuleError('Warehouse not found in this tenant');
        }
        const po = await poRepo.createPO(client, {
          supplierId: supplier_id,
          warehouseId: warehouse_id,
        });
        const poItems = [];
        for (const item of items) {
          poItems.push(
            await poRepo.createPOItem(client, {
              poId: po.id,
              variantId: item.variant_id,
              quantity: item.quantity,
              unitCost: item.unit_cost,
            }),
          );
        }
        return toPurchaseOrderDto(po, poItems);
      });

      auditRecorder?.record?.({
        action: 'purchase_order.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'purchase_order',
        resource_id: dto.id,
        request_id: requestId,
      });
      return dto;
    },

    /** AX-076: List procurement orders */
    async listPurchaseOrders({ tenant, limit = 50, status, supplier_id }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const rows = await poRepo.list(client, { limit, status, supplierId: supplier_id });
        const items = await poRepo.listItems(
          client,
          rows.map((r) => r.id),
        );
        const byPo = new Map();
        for (const i of items) {
          if (!byPo.has(i.purchase_order_id)) byPo.set(i.purchase_order_id, []);
          byPo.get(i.purchase_order_id).push(i);
        }
        return rows.map((po) => toPurchaseOrderDto(po, byPo.get(po.id) || []));
      });
    },

    /** AX-077: Read procurement order */
    async getPurchaseOrder({ tenant, purchaseOrderId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const po = await poRepo.findById(client, purchaseOrderId);
        if (!po) {
          throw new NotFoundError('Purchase order not found');
        }
        const items = await poRepo.listItems(client, [po.id]);
        return toPurchaseOrderDto(po, items);
      });
    },

    /** AX-078: Submit purchase order (draft -> submitted) */
    async submitPurchaseOrder({ tenant, auth, requestId, purchaseOrderId }) {
      const dto = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const po = await poRepo.findByIdForUpdate(client, purchaseOrderId);
        if (!po) {
          throw new NotFoundError('Purchase order not found');
        }
        if (po.status !== 'draft') {
          throw new ConflictError(
            `Purchase order in status '${po.status}' cannot be submitted`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        const updated = await poRepo.submitPO(client, purchaseOrderId);
        const items = await poRepo.listItems(client, [purchaseOrderId]);
        return toPurchaseOrderDto(updated, items);
      });

      auditRecorder?.record?.({
        action: 'purchase_order.submitted',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'purchase_order',
        resource_id: dto.id,
        request_id: requestId,
      });
      return dto;
    },

    /** AX-079: Receive purchased inventory atomically (J22 + J24) */
    async receiveGoods({ tenant, auth, requestId, purchaseOrderId, items }) {
      const dto = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const po = await poRepo.findByIdForUpdate(client, purchaseOrderId);
        if (!po) {
          throw new NotFoundError('Purchase order not found');
        }
        if (!['submitted', 'partially_received'].includes(po.status)) {
          throw new ConflictError(
            `Cannot receive goods for purchase order in status '${po.status}'`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }

        const poItems = await poRepo.listItems(client, [purchaseOrderId]);
        const poItemMap = new Map(poItems.map((i) => [i.id, i]));
        const alreadyReceivedMap = await poRepo.sumReceivedByPOItemIds(
          client,
          poItems.map((i) => i.id),
        );

        const requestedByItem = new Map();
        for (const reqItem of items) {
          if (!poItemMap.has(reqItem.purchase_order_item_id)) {
            throw new BusinessRuleError(
              `Purchase order item ${reqItem.purchase_order_item_id} does not belong to this PO`,
            );
          }
          requestedByItem.set(
            reqItem.purchase_order_item_id,
            (requestedByItem.get(reqItem.purchase_order_item_id) || 0) + reqItem.quantity_received,
          );
        }

        for (const [poItemId, reqQty] of requestedByItem.entries()) {
          const orderedQty = Number(poItemMap.get(poItemId).quantity);
          const already = alreadyReceivedMap.get(poItemId) || 0;
          if (already + reqQty > orderedQty) {
            throw new BusinessRuleError(
              `Cannot receive ${reqQty} units for PO item ${poItemId}; only ${orderedQty - already} remaining`,
            );
          }
        }

        const receipt = await poRepo.createGoodsReceipt(client, {
          poId: purchaseOrderId,
          warehouseId: po.warehouse_id,
        });
        const createdLines = [];
        for (const reqItem of items) {
          const poItem = poItemMap.get(reqItem.purchase_order_item_id);
          createdLines.push(
            await poRepo.createGoodsReceiptItem(client, {
              goodsReceiptId: receipt.id,
              poItemId: poItem.id,
              quantityReceived: reqItem.quantity_received,
            }),
          );
          const invItem = await stockRepo.upsertInventoryOnReceipt(client, {
            warehouseId: po.warehouse_id,
            variantId: poItem.variant_id,
            qtyAdded: reqItem.quantity_received,
          });
          await stockRepo.insertMovement(client, {
            inventoryItemId: invItem.id,
            purchaseOrderItemId: poItem.id,
            quantityDelta: reqItem.quantity_received,
            reason: 'goods_receipt',
          });
        }

        // Reconcile PO status (J24)
        let allReceived = true;
        for (const pi of poItems) {
          const totalAfter =
            (alreadyReceivedMap.get(pi.id) || 0) + (requestedByItem.get(pi.id) || 0);
          if (totalAfter < Number(pi.quantity)) {
            allReceived = false;
            break;
          }
        }
        await poRepo.updatePOStatus(
          client,
          purchaseOrderId,
          allReceived ? 'received' : 'partially_received',
        );

        return toGoodsReceiptDto(receipt, createdLines);
      });

      auditRecorder?.record?.({
        action: 'goods_receipt.posted',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'goods_receipt',
        resource_id: dto.id,
        request_id: requestId,
      });
      return dto;
    },
  };
}

import { BusinessRuleError, ConflictError, ErrorCodes, NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import {
  toInventoryItemDto,
  toStockAdjustmentDto,
  toStockMovementDto,
  toStockReservationDto,
} from './stock.dto.js';

/**
 * Inventory Stock Service (AX-067..AX-071) + real `inventoryPort` adapter for Phase 4 checkout/cancel.
 */
export function createStockService({ pool, stockRepo, config, auditRecorder }) {
  return {
    /** AX-067: Read stock by variant and warehouse */
    async listInventory({ tenant, limit = 50, variant_id, warehouse_id }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        stockRepo.listInventory(client, {
          limit,
          variantId: variant_id,
          warehouseId: warehouse_id,
        }),
      );
      return rows.map(toInventoryItemDto);
    },

    /** AX-068: Review stock movement history */
    async listMovements({ tenant, inventoryItemId, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const item = await stockRepo.findInventoryItemById(client, inventoryItemId);
        if (!item) {
          throw new NotFoundError('Inventory item not found');
        }
        return stockRepo.listMovements(client, inventoryItemId, limit);
      });
      return rows.map(toStockMovementDto);
    },

    /** AX-069: Request stock correction (pending approval) */
    async requestAdjustment({ tenant, auth, requestId, inventoryItemId, quantity_delta, reason }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const item = await stockRepo.findInventoryItemById(client, inventoryItemId);
        if (!item) {
          throw new NotFoundError('Inventory item not found');
        }
        return stockRepo.createAdjustment(client, {
          inventoryItemId,
          quantityDelta: quantity_delta,
          reason,
        });
      });

      auditRecorder?.record?.({
        action: 'stock_adjustment.requested',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'stock_adjustment',
        resource_id: created.id,
        request_id: requestId,
      });
      return toStockAdjustmentDto(created);
    },

    /** AX-070: Approve and post stock adjustment atomically with optimistic version guard */
    async approveAdjustment({
      tenant,
      auth,
      membership,
      requestId,
      adjustmentId,
      expected_version: expectedVersion,
    }) {
      const result = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const adj = await stockRepo.findAdjustmentForUpdate(client, adjustmentId);
        if (!adj) {
          throw new NotFoundError('Stock adjustment not found');
        }
        if (adj.approved_by !== null) {
          throw new ConflictError(
            'Stock adjustment has already been approved and posted',
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }

        const item = await stockRepo.findInventoryItemByIdForUpdate(client, adj.inventory_item_id);
        if (!item) {
          throw new NotFoundError('Inventory item not found');
        }
        if (expectedVersion !== undefined && Number(item.version) !== expectedVersion) {
          throw new ConflictError(
            'Inventory item version mismatch; reload and retry',
            ErrorCodes.VERSION_CONFLICT,
          );
        }

        const nextOnHand = Number(item.on_hand) + Number(adj.quantity_delta);
        if (nextOnHand < Number(item.reserved) || nextOnHand < 0) {
          throw new BusinessRuleError(
            'Adjustment would reduce available stock below reserved quantity',
            ErrorCodes.INSUFFICIENT_STOCK,
          );
        }

        const updatedItem = await stockRepo.applyStockDeltaOptimistic(client, {
          inventoryItemId: item.id,
          delta: Number(adj.quantity_delta),
          expectedVersion: Number(item.version),
        });
        if (!updatedItem) {
          throw new ConflictError(
            'Concurrent inventory update conflict',
            ErrorCodes.VERSION_CONFLICT,
          );
        }

        const approverRef = membership?.id ?? auth.userId;
        const approvedAdj = await stockRepo.markAdjustmentApproved(client, adj.id, approverRef);
        const movement = await stockRepo.insertMovement(client, {
          inventoryItemId: item.id,
          quantityDelta: Number(adj.quantity_delta),
          reason: adj.reason,
        });
        return {
          adjustment: toStockAdjustmentDto(approvedAdj),
          inventory_item: toInventoryItemDto(updatedItem),
          movement: toStockMovementDto(movement),
        };
      });

      auditRecorder?.record?.({
        action: 'stock_adjustment.approved',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'stock_adjustment',
        resource_id: result.adjustment.id,
        request_id: requestId,
      });
      return result;
    },

    /** AX-071: Review current stock holds */
    async listReservations({ tenant, inventoryItemId, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const item = await stockRepo.findInventoryItemById(client, inventoryItemId);
        if (!item) {
          throw new NotFoundError('Inventory item not found');
        }
        return stockRepo.listReservationsByItem(client, inventoryItemId, limit);
      });
      return rows.map(toStockReservationDto);
    },

    /**
     * Real transactional `inventoryPort` adapter used by Phase 4 checkout (AX-054) & cancel (AX-057).
     * Guarantees consistent lock ordering, no overselling, and exact reserved/reservation sync.
     */
    inventoryPort: {
      isAvailable: true,
      async reserveForOrderItems(client, { items }) {
        const expiresAt = new Date(
          Date.now() + (config.RESERVATION_TTL_SECONDS ?? 900) * 1000,
        ).toISOString();

        // Deterministic sort by variant_id prevents cross-transaction deadlocks
        const orderedItems = [...items].sort((a, b) =>
          String(a.variant_id).localeCompare(String(b.variant_id)),
        );

        const created = [];
        for (const oi of orderedItems) {
          let remaining = Number(oi.quantity);
          const candidateRows = await stockRepo.findReservableItemsForVariantForUpdate(
            client,
            oi.variant_id,
          );
          const totalAvailable = candidateRows.reduce(
            (sum, inv) => sum + Math.max(0, Number(inv.on_hand) - Number(inv.reserved)),
            0,
          );
          if (totalAvailable < remaining) {
            throw new ConflictError(
              `Insufficient available stock for variant ${oi.variant_id}`,
              ErrorCodes.INSUFFICIENT_STOCK,
            );
          }

          for (const inv of candidateRows) {
            if (remaining <= 0) break;
            const available = Number(inv.on_hand) - Number(inv.reserved);
            if (available <= 0) continue;
            const allocate = Math.min(available, remaining);

            const updatedInv = await stockRepo.incrementReserved(client, {
              inventoryItemId: inv.id,
              qty: allocate,
              expectedVersion: Number(inv.version),
            });
            if (!updatedInv) {
              throw new ConflictError(
                'Concurrent stock reservation conflict',
                ErrorCodes.VERSION_CONFLICT,
              );
            }
            created.push(
              await stockRepo.createReservation(client, {
                inventoryItemId: inv.id,
                orderItemId: oi.id,
                quantity: allocate,
                expiresAt,
              }),
            );
            remaining -= allocate;
          }

          if (remaining > 0) {
            throw new ConflictError(
              `Insufficient available stock for variant ${oi.variant_id}`,
              ErrorCodes.INSUFFICIENT_STOCK,
            );
          }
        }
        return created;
      },

      async releaseForOrder(client, { orderId }) {
        const active = await stockRepo.findActiveReservationsByOrderForUpdate(client, orderId);
        for (const sr of active) {
          await stockRepo.updateReservationStatus(client, sr.id, 'released');
          await stockRepo.decrementReserved(client, {
            inventoryItemId: sr.inventory_item_id,
            qty: Number(sr.quantity),
          });
        }
        return active.length;
      },
    },
  };
}

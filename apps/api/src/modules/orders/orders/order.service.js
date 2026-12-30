import { ConflictError, ErrorCodes, NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toOrderDto } from './order.dto.js';
import { toShipmentDto } from '../shipments/shipment.dto.js';

const CANCELLABLE_STATUSES = new Set(['pending', 'confirmed']);

export function createOrderService({
  pool,
  orderRepo,
  shipmentRepo,
  inventoryPort,
  auditRecorder,
}) {
  return {
    /** AX-055: List permitted orders */
    async listOrders({ tenant, limit = 25, cursor, customer_id, status }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const rows = await orderRepo.listOrders(client, {
          limit,
          cursor,
          customerId: customer_id,
          status,
        });
        const hasMore = rows.length > limit;
        const page = hasMore ? rows.slice(0, limit) : rows;
        const items = await orderRepo.listOrderItems(
          client,
          page.map((o) => o.id),
        );
        const itemsByOrder = new Map();
        for (const item of items) {
          if (!itemsByOrder.has(item.order_id)) itemsByOrder.set(item.order_id, []);
          itemsByOrder.get(item.order_id).push(item);
        }
        return {
          items: page.map((o) => toOrderDto(o, itemsByOrder.get(o.id) || [])),
          meta: {
            limit,
            has_more: hasMore,
            next_cursor: hasMore ? page[page.length - 1].id : null,
          },
        };
      });
    },

    /** AX-056: Read an order with items & shipments */
    async getOrder({ tenant, orderId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const order = await orderRepo.findOrderById(client, orderId);
        if (!order) {
          throw new NotFoundError('Order not found');
        }
        const items = await orderRepo.listOrderItems(client, [order.id]);
        const shipments = await shipmentRepo.listShipmentsByOrder(client, order.id);
        return toOrderDto(
          order,
          items,
          shipments.map((s) => toShipmentDto(s)),
        );
      });
    },

    /** AX-057: Cancel eligible order (releases reservations via inventoryPort when wired) */
    async cancelOrder({ tenant, auth, requestId, orderId }) {
      const cancelled = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const order = await orderRepo.findOrderByIdForUpdate(client, orderId);
        if (!order) {
          throw new NotFoundError('Order not found');
        }
        if (!CANCELLABLE_STATUSES.has(order.status)) {
          throw new ConflictError(
            `Order in status '${order.status}' cannot be cancelled`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }

        const updated = await orderRepo.updateOrderStatus(client, orderId, 'cancelled');
        if (inventoryPort?.isAvailable && typeof inventoryPort.releaseForOrder === 'function') {
          await inventoryPort.releaseForOrder(client, { tenant, orderId });
        }
        const items = await orderRepo.listOrderItems(client, [orderId]);
        return toOrderDto(updated, items);
      });

      auditRecorder?.record?.({
        action: 'order.cancelled',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'order',
        resource_id: cancelled.id,
        request_id: requestId,
      });
      return cancelled;
    },
  };
}

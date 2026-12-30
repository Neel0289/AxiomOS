import { BusinessRuleError, ConflictError, ErrorCodes, NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toShipmentDto } from './shipment.dto.js';

const SHIPMENT_TRANSITIONS = Object.freeze({
  pending: new Set(['packed', 'in_transit', 'cancelled']),
  packed: new Set(['in_transit', 'cancelled']),
  in_transit: new Set(['delivered', 'failed']),
  failed: new Set(['in_transit', 'cancelled']),
  delivered: new Set([]),
  cancelled: new Set([]),
});

export function createShipmentService({ pool, orderRepo, shipmentRepo, auditRecorder }) {
  return {
    /** AX-058: Create shipment with mandatory carrier & shipped-quantity guard */
    async createShipment({ tenant, auth, requestId, orderId, carrier, tracking_number, items }) {
      const dto = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const order = await orderRepo.findOrderByIdForUpdate(client, orderId);
        if (!order) {
          throw new NotFoundError('Order not found');
        }
        if (order.status === 'cancelled') {
          throw new ConflictError(
            'Cannot create shipment for a cancelled order',
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }

        const orderItems = await orderRepo.listOrderItems(client, [orderId]);
        const orderItemMap = new Map(orderItems.map((oi) => [oi.id, oi]));

        // Aggregate requested quantities per order_item_id
        const requestedByItem = new Map();
        for (const reqItem of items) {
          if (!orderItemMap.has(reqItem.order_item_id)) {
            throw new BusinessRuleError(
              `Order item ${reqItem.order_item_id} does not belong to this order`,
            );
          }
          requestedByItem.set(
            reqItem.order_item_id,
            (requestedByItem.get(reqItem.order_item_id) || 0) + reqItem.quantity,
          );
        }

        const shippedMap = await shipmentRepo.sumShippedQuantitiesByOrderItem(client, [
          ...requestedByItem.keys(),
        ]);
        for (const [oiId, reqQty] of requestedByItem.entries()) {
          const orderedQty = orderItemMap.get(oiId).quantity;
          const alreadyShipped = shippedMap.get(oiId) || 0;
          if (alreadyShipped + reqQty > orderedQty) {
            throw new BusinessRuleError(
              `Cannot ship ${reqQty} units of item ${oiId}; only ${orderedQty - alreadyShipped} remaining`,
            );
          }
        }

        const shipment = await shipmentRepo.createShipment(client, {
          orderId,
          carrier,
          trackingNumber: tracking_number ?? null,
        });
        const createdItems = [];
        for (const reqItem of items) {
          createdItems.push(
            await shipmentRepo.createShipmentItem(client, {
              shipmentId: shipment.id,
              orderItemId: reqItem.order_item_id,
              quantity: reqItem.quantity,
            }),
          );
        }
        return toShipmentDto(shipment, createdItems);
      });

      auditRecorder?.record?.({
        action: 'shipment.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'shipment',
        resource_id: dto.id,
        request_id: requestId,
      });
      return dto;
    },

    /** AX-059: Update shipment tracking/state with legal transition enforcement */
    async updateShipment({ tenant, auth, requestId, shipmentId, body }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existing = await shipmentRepo.findShipmentByIdForUpdate(client, shipmentId);
        if (!existing) {
          throw new NotFoundError('Shipment not found');
        }
        if (body.status && body.status !== existing.status) {
          const allowed = SHIPMENT_TRANSITIONS[existing.status] || new Set();
          if (!allowed.has(body.status)) {
            throw new ConflictError(
              `Invalid shipment transition from '${existing.status}' to '${body.status}'`,
              ErrorCodes.INVALID_STATE_TRANSITION,
            );
          }
        }
        return shipmentRepo.updateShipment(client, shipmentId, {
          carrier: body.carrier,
          hasTrackingNumber: Object.prototype.hasOwnProperty.call(body, 'tracking_number'),
          trackingNumber: body.tracking_number,
          status: body.status,
        });
      });

      auditRecorder?.record?.({
        action: 'shipment.updated',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'shipment',
        resource_id: updated.id,
        request_id: requestId,
      });
      return toShipmentDto(updated);
    },

    /** AX-060: List order deliveries */
    async listOrderShipments({ tenant, orderId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const order = await orderRepo.findOrderById(client, orderId);
        if (!order) {
          throw new NotFoundError('Order not found');
        }
        const shipments = await shipmentRepo.listShipmentsByOrder(client, orderId);
        const items = await shipmentRepo.listShipmentItemsByShipmentIds(
          client,
          shipments.map((s) => s.id),
        );
        const byShipment = new Map();
        for (const item of items) {
          if (!byShipment.has(item.shipment_id)) byShipment.set(item.shipment_id, []);
          byShipment.get(item.shipment_id).push(item);
        }
        return shipments.map((s) => toShipmentDto(s, byShipment.get(s.id) || []));
      });
    },
  };
}

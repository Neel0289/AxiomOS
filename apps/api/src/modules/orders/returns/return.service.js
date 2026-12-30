import {
  BusinessRuleError,
  ConflictError,
  ErrorCodes,
  ForbiddenError,
  NotFoundError,
} from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toReturnDto } from './return.dto.js';

export function createReturnService({ pool, orderRepo, returnRepo, auditRecorder }) {
  return {
    /** AX-061: Open return with mandatory reason, ownership check & quantity guard */
    async createReturn({
      tenant,
      auth,
      requestId,
      orderId,
      customer_id: customerId,
      reason,
      items,
    }) {
      const dto = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const order = await orderRepo.findOrderByIdForUpdate(client, orderId);
        if (!order) {
          throw new NotFoundError('Order not found');
        }
        if (order.customer_id !== customerId) {
          throw new ForbiddenError('Order does not belong to this customer');
        }
        if (order.status === 'cancelled') {
          throw new ConflictError(
            'Cannot request a return for a cancelled order',
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }

        const orderItems = await orderRepo.listOrderItems(client, [orderId]);
        const orderItemMap = new Map(orderItems.map((oi) => [oi.id, oi]));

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

        const returnedMap = await returnRepo.sumReturnedQuantitiesByOrderItem(client, [
          ...requestedByItem.keys(),
        ]);
        for (const [oiId, reqQty] of requestedByItem.entries()) {
          const orderedQty = orderItemMap.get(oiId).quantity;
          const alreadyReturned = returnedMap.get(oiId) || 0;
          if (alreadyReturned + reqQty > orderedQty) {
            throw new BusinessRuleError(
              `Cannot return ${reqQty} units of item ${oiId}; only ${orderedQty - alreadyReturned} eligible`,
            );
          }
        }

        const createdReturn = await returnRepo.createReturn(client, {
          orderId,
          customerId,
          reason,
        });
        const createdItems = [];
        for (const reqItem of items) {
          createdItems.push(
            await returnRepo.createReturnItem(client, {
              returnId: createdReturn.id,
              orderItemId: reqItem.order_item_id,
              quantity: reqItem.quantity,
            }),
          );
        }
        return toReturnDto(createdReturn, createdItems);
      });

      auditRecorder?.record?.({
        action: 'return.requested',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'return',
        resource_id: dto.id,
        request_id: requestId,
      });
      return dto;
    },

    /** AX-062: Check return status */
    async getReturn({ tenant, returnId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const ret = await returnRepo.findReturnById(client, returnId);
        if (!ret) {
          throw new NotFoundError('Return not found');
        }
        const items = await returnRepo.listReturnItems(client, returnId);
        return toReturnDto(ret, items);
      });
    },

    /** AX-063: Approve or reject return */
    async decideReturn({ tenant, auth, requestId, returnId, decision }) {
      const dto = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const ret = await returnRepo.findReturnByIdForUpdate(client, returnId);
        if (!ret) {
          throw new NotFoundError('Return not found');
        }
        if (ret.status !== 'requested') {
          throw new ConflictError(
            `Return in status '${ret.status}' cannot be decided`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        const updated = await returnRepo.updateReturnStatus(client, returnId, decision);
        const items = await returnRepo.listReturnItems(client, returnId);
        return toReturnDto(updated, items);
      });

      auditRecorder?.record?.({
        action: `return.${decision}`,
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'return',
        resource_id: dto.id,
        request_id: requestId,
      });
      return dto;
    },
  };
}

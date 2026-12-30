import { okEnvelope } from '@axiom/contracts';

export function createOrderController(orderService) {
  return {
    list: async (req, res) => {
      const result = await orderService.listOrders({
        tenant: req.tenant,
        ...req.validatedQuery,
      });
      res.status(200).json(okEnvelope(result.items, req.requestId, result.meta));
    },
    getById: async (req, res) => {
      const data = await orderService.getOrder({
        tenant: req.tenant,
        orderId: req.validatedParams.orderId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    cancel: async (req, res) => {
      const data = await orderService.cancelOrder({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        orderId: req.validatedParams.orderId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}

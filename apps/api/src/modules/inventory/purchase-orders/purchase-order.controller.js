import { okEnvelope } from '@axiom/contracts';

export function createPurchaseOrderController(poService) {
  return {
    create: async (req, res) => {
      const data = await poService.createPurchaseOrder({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    list: async (req, res) => {
      const data = await poService.listPurchaseOrders({
        tenant: req.tenant,
        ...req.validatedQuery,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    getById: async (req, res) => {
      const data = await poService.getPurchaseOrder({
        tenant: req.tenant,
        purchaseOrderId: req.validatedParams.purchaseOrderId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    submit: async (req, res) => {
      const data = await poService.submitPurchaseOrder({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        purchaseOrderId: req.validatedParams.purchaseOrderId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    receiveGoods: async (req, res) => {
      const data = await poService.receiveGoods({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        purchaseOrderId: req.validatedParams.purchaseOrderId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
  };
}

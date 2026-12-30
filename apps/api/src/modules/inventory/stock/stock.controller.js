import { okEnvelope } from '@axiom/contracts';

export function createStockController(stockService) {
  return {
    listInventory: async (req, res) => {
      const data = await stockService.listInventory({
        tenant: req.tenant,
        ...req.validatedQuery,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    listMovements: async (req, res) => {
      const data = await stockService.listMovements({
        tenant: req.tenant,
        inventoryItemId: req.validatedParams.inventoryItemId,
        limit: req.validatedQuery?.limit ?? 50,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    requestAdjustment: async (req, res) => {
      const data = await stockService.requestAdjustment({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        inventoryItemId: req.validatedParams.inventoryItemId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    approveAdjustment: async (req, res) => {
      const data = await stockService.approveAdjustment({
        tenant: req.tenant,
        auth: req.auth,
        membership: req.membership,
        requestId: req.requestId,
        adjustmentId: req.validatedParams.adjustmentId,
        ...req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    listReservations: async (req, res) => {
      const data = await stockService.listReservations({
        tenant: req.tenant,
        inventoryItemId: req.validatedParams.inventoryItemId,
        limit: req.validatedQuery?.limit ?? 50,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}

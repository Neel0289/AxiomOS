import { okEnvelope } from '@axiom/contracts';

export function createWarehouseController(warehouseService) {
  return {
    list: async (req, res) => {
      const data = await warehouseService.listWarehouses({
        tenant: req.tenant,
        limit: req.validatedQuery?.limit ?? 50,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    create: async (req, res) => {
      const data = await warehouseService.createWarehouse({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    update: async (req, res) => {
      const data = await warehouseService.updateWarehouse({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        warehouseId: req.validatedParams.warehouseId,
        body: req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}

import { okEnvelope } from '@axiom/contracts';

export function createSupplierController(supplierService) {
  return {
    list: async (req, res) => {
      const data = await supplierService.listSuppliers({
        tenant: req.tenant,
        limit: req.validatedQuery?.limit ?? 50,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    create: async (req, res) => {
      const data = await supplierService.createSupplier({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    update: async (req, res) => {
      const data = await supplierService.updateSupplier({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        supplierId: req.validatedParams.supplierId,
        body: req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}

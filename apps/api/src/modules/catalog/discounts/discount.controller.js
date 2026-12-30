import { okEnvelope } from '@axiom/contracts';

export function createDiscountController(discountService) {
  return {
    list: async (req, res) => {
      const data = await discountService.listDiscounts({
        tenant: req.tenant,
        limit: req.validatedQuery?.limit ?? 50,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    create: async (req, res) => {
      const data = await discountService.createDiscount({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        body: req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    update: async (req, res) => {
      const data = await discountService.updateDiscount({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        discountId: req.validatedParams.discountId,
        body: req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}

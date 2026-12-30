import { okEnvelope } from '@axiom/contracts';

export function createReturnController(returnService) {
  return {
    create: async (req, res) => {
      const data = await returnService.createReturn({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        orderId: req.validatedParams.orderId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    getById: async (req, res) => {
      const data = await returnService.getReturn({
        tenant: req.tenant,
        returnId: req.validatedParams.returnId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    decide: async (req, res) => {
      const data = await returnService.decideReturn({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        returnId: req.validatedParams.returnId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
  };
}

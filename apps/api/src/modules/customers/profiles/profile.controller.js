import { okEnvelope } from '@axiom/contracts';

export function createCustomerProfileController(customerProfileService) {
  return {
    list: async (req, res) => {
      const result = await customerProfileService.listCustomers({
        tenant: req.tenant,
        ...req.validatedQuery,
      });
      res.status(200).json(okEnvelope(result.items, req.requestId, result.meta));
    },
    create: async (req, res) => {
      const data = await customerProfileService.createCustomer({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    getById: async (req, res) => {
      const data = await customerProfileService.getCustomer({
        tenant: req.tenant,
        customerId: req.validatedParams.customerId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    update: async (req, res) => {
      const data = await customerProfileService.updateCustomer({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        customerId: req.validatedParams.customerId,
        body: req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}

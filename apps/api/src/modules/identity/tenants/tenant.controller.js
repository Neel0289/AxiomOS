import { okEnvelope } from '@axiom/contracts';

export function createTenantController(tenantService) {
  return {
    list: async (req, res) => {
      const data = await tenantService.listTenants({
        auth: req.auth,
        limit: req.validatedQuery?.limit ?? 25,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    create: async (req, res) => {
      const data = await tenantService.createTenant({
        auth: req.auth,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    getById: async (req, res) => {
      const data = await tenantService.getTenant({ tenant: req.tenant });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    update: async (req, res) => {
      const data = await tenantService.updateTenant({
        tenant: req.tenant,
        ...req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    adminUpdateStatus: async (req, res) => {
      const data = await tenantService.updateTenantStatus({
        tenantId: req.validatedParams.tenantId,
        status: req.validatedBody.status,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}

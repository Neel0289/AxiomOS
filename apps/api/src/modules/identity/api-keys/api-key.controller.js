import { okEnvelope } from '@axiom/contracts';

export function createApiKeyController(apiKeyService) {
  return {
    list: async (req, res) => {
      const data = await apiKeyService.listApiKeys({
        tenant: req.tenant,
        limit: req.validatedQuery?.limit ?? 25,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    create: async (req, res) => {
      const data = await apiKeyService.createApiKey({
        tenant: req.tenant,
        auth: req.auth,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    revoke: async (req, res) => {
      const data = await apiKeyService.revokeApiKey({
        tenant: req.tenant,
        keyId: req.validatedParams.keyId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}

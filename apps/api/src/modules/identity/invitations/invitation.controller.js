import { okEnvelope } from '@axiom/contracts';

export function createInvitationController(invitationService) {
  return {
    create: async (req, res) => {
      const data = await invitationService.createInvitation({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    accept: async (req, res) => {
      const data = await invitationService.acceptInvitation({
        auth: req.auth,
        ...req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}

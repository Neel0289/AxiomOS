import { okEnvelope } from '@axiom/contracts';

export function createMembershipController(membershipService) {
  return {
    list: async (req, res) => {
      const data = await membershipService.listMemberships({
        tenant: req.tenant,
        limit: req.validatedQuery?.limit ?? 25,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    update: async (req, res) => {
      const hasRoleId = Object.prototype.hasOwnProperty.call(req.validatedBody, 'role_id');
      const data = await membershipService.updateMembership({
        tenant: req.tenant,
        membershipId: req.validatedParams.membershipId,
        role_id: req.validatedBody.role_id,
        hasRoleId,
        status: req.validatedBody.status,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}

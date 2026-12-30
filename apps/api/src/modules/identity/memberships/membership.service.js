import { BusinessRuleError, NotFoundError } from '@axiom/contracts';
import { toMembershipDto } from './membership.dto.js';

/**
 * Membership management service (AX-015, AX-016).
 */
export function createMembershipService({ membershipRepo }) {
  return {
    /** AX-015: List business members */
    async listMemberships({ tenant, limit = 25 }) {
      const rows = await membershipRepo.listByTenant(tenant.id, limit);
      return rows.map(toMembershipDto);
    },

    /** AX-016: Change member role or status */
    async updateMembership({ tenant, membershipId, role_id: roleId, hasRoleId, status }) {
      const existing = await membershipRepo.findByIdAndTenant(membershipId, tenant.id);
      if (!existing) {
        throw new NotFoundError('Membership not found in this tenant');
      }

      if (hasRoleId && roleId !== null) {
        const role = await membershipRepo.findAssignableRole(roleId, tenant.id);
        if (!role) {
          throw new BusinessRuleError('Specified role is not valid for this tenant');
        }
      }

      const updated = await membershipRepo.updateMembership({
        membershipId,
        tenantId: tenant.id,
        roleId,
        hasRoleId,
        status,
      });
      if (!updated) {
        throw new NotFoundError('Membership not found in this tenant');
      }
      return toMembershipDto(updated);
    },
  };
}

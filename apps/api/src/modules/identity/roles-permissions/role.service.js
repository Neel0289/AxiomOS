import { BusinessRuleError, ForbiddenError, NotFoundError } from '@axiom/contracts';
import { withTransaction } from '@axiom/database';

/**
 * Role & Permission Service (AX-019..AX-021).
 * System/global roles cannot be mutated by tenant callers.
 */
export function createRoleService({ pool, roleRepo }) {
  return {
    /** AX-019: List roles in tenant (includes global system roles read-only) */
    async listRoles({ tenant }) {
      return roleRepo.listRolesWithPermissions(tenant.id);
    },

    /** AX-020: Create tenant-scoped custom role */
    async createRole({ tenant, name }) {
      const role = await roleRepo.createTenantRole({ tenantId: tenant.id, name });
      return { ...role, permissions: [] };
    },

    /** AX-021: Assign permissions to a tenant-owned role atomically */
    async assignPermissions({ tenant, roleId, permission_codes: permissionCodes }) {
      const uniqueCodes = [...new Set(permissionCodes)];

      return withTransaction(pool, async (client) => {
        const role = await roleRepo.findTenantOwnedRole(roleId, tenant.id, client);
        if (!role) {
          throw new NotFoundError('Tenant role not found');
        }
        if (role.is_system) {
          throw new ForbiddenError('System roles cannot be modified');
        }

        const found = await roleRepo.findPermissionsByCodes(uniqueCodes, client);
        if (found.length !== uniqueCodes.length) {
          const foundSet = new Set(found.map((p) => p.code));
          const missing = uniqueCodes.filter((c) => !foundSet.has(c));
          throw new BusinessRuleError('Unknown permission code(s)', undefined, { missing });
        }

        await roleRepo.replaceRolePermissions(
          role.id,
          found.map((p) => p.id),
          client,
        );
        return {
          ...role,
          permissions: found.map((p) => p.code).sort(),
        };
      });
    },
  };
}

import { okEnvelope } from '@axiom/contracts';

export function createRoleController(roleService) {
  return {
    list: async (req, res) => {
      const data = await roleService.listRoles({ tenant: req.tenant });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    create: async (req, res) => {
      const data = await roleService.createRole({
        tenant: req.tenant,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    assignPermissions: async (req, res) => {
      const data = await roleService.assignPermissions({
        tenant: req.tenant,
        roleId: req.validatedParams.roleId,
        ...req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}

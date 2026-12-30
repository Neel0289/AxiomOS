import { z } from 'zod';
import { uuidSchema } from '@axiom/contracts';

export const roleParamsSchema = z
  .object({
    tenantId: uuidSchema,
    roleId: uuidSchema,
  })
  .strict();

export const createRoleSchema = z
  .object({
    name: z.string().trim().min(2, 'Role name is required').max(100),
  })
  .strict();

export const assignRolePermissionsSchema = z
  .object({
    permission_codes: z.array(z.string().trim().min(2).max(120)).max(200),
  })
  .strict();

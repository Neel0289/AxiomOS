import { z } from 'zod';
import { MEMBERSHIP_STATUSES, uuidSchema } from '@axiom/contracts';

export const membershipParamsSchema = z
  .object({
    tenantId: uuidSchema,
    membershipId: uuidSchema,
  })
  .strict();

export const updateMembershipSchema = z
  .object({
    role_id: uuidSchema.nullable().optional(),
    status: z.enum(MEMBERSHIP_STATUSES).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field (role_id or status) is required',
  });

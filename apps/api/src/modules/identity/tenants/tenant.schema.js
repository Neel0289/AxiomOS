import { z } from 'zod';
import { TENANT_STATUSES, uuidSchema } from '@axiom/contracts';

export const tenantIdParamSchema = z.object({ tenantId: uuidSchema }).strict();

export const createTenantSchema = z
  .object({
    business_name: z.string().trim().min(2, 'Business name is required').max(200),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/,
        'Slug must be lowercase alphanumeric with hyphens',
      ),
  })
  .strict();

export const updateTenantSchema = z
  .object({
    business_name: z.string().trim().min(2).max(200).optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/,
        'Slug must be lowercase alphanumeric with hyphens',
      )
      .optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

export const adminUpdateTenantStatusSchema = z
  .object({
    status: z.enum(TENANT_STATUSES),
  })
  .strict();

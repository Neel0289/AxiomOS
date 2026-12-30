import { z } from 'zod';
import { uuidSchema } from '@axiom/contracts';

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{0,118}[a-z0-9]$/, 'Slug must be lowercase alphanumeric with hyphens');

export const categoryIdParamSchema = z.object({ categoryId: uuidSchema }).strict();

export const createCategorySchema = z
  .object({
    parent_id: uuidSchema.nullable().optional(),
    name: z.string().trim().min(1, 'Category name is required').max(150),
    slug: slugSchema,
  })
  .strict();

export const updateCategorySchema = z
  .object({
    parent_id: uuidSchema.nullable().optional(),
    name: z.string().trim().min(1).max(150).optional(),
    slug: slugSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

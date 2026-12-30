import { z } from 'zod';
import { uuidSchema } from '@axiom/contracts';

export const warehouseIdParamSchema = z.object({ warehouseId: uuidSchema }).strict();

/**
 * Approved amendment: `address` is required and nonblank.
 */
export const createWarehouseSchema = z
  .object({
    name: z.string().trim().min(1, 'Warehouse name is required').max(150),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2, 'Warehouse code is required')
      .max(64)
      .regex(
        /^[A-Z0-9_-]+$/,
        'Code must contain only uppercase letters, digits, hyphens, or underscores',
      ),
    address: z.string().trim().min(1, 'Warehouse address is required').max(500),
  })
  .strict();

export const updateWarehouseSchema = z
  .object({
    name: z.string().trim().min(1).max(150).optional(),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(64)
      .regex(/^[A-Z0-9_-]+$/)
      .optional(),
    address: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

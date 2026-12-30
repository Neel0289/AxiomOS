import { z } from 'zod';
import { uuidSchema } from '@axiom/contracts';

export const inventoryItemIdParamSchema = z.object({ inventoryItemId: uuidSchema }).strict();
export const adjustmentIdParamSchema = z.object({ adjustmentId: uuidSchema }).strict();

export const listInventoryQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    variant_id: uuidSchema.optional(),
    warehouse_id: uuidSchema.optional(),
  })
  .strict();

export const createAdjustmentSchema = z
  .object({
    quantity_delta: z.coerce
      .number()
      .int()
      .min(-100000)
      .max(100000)
      .refine((v) => v !== 0, { message: 'quantity_delta cannot be zero' }),
    reason: z.string().trim().min(1, 'Adjustment reason is required').max(500),
  })
  .strict();

export const approveAdjustmentSchema = z
  .object({
    expected_version: z.coerce.number().int().min(1).optional(),
  })
  .strict();

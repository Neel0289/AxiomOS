import { z } from 'zod';
import { uuidSchema } from '@axiom/contracts';

export const returnIdParamSchema = z.object({ returnId: uuidSchema }).strict();

/**
 * Approved amendment: `reason` is required & nonblank on return creation.
 */
export const createReturnSchema = z
  .object({
    customer_id: uuidSchema,
    reason: z.string().trim().min(1, 'Return reason is required').max(1000),
    items: z
      .array(
        z
          .object({
            order_item_id: uuidSchema,
            quantity: z.coerce.number().int().min(1).max(10000),
          })
          .strict(),
      )
      .min(1, 'At least one return item is required')
      .max(200),
  })
  .strict();

export const decideReturnSchema = z
  .object({
    decision: z.enum(['approved', 'rejected']),
  })
  .strict();

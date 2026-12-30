import { z } from 'zod';
import { ORDER_STATUSES, uuidSchema } from '@axiom/contracts';

export const orderIdParamSchema = z.object({ orderId: uuidSchema }).strict();

export const listOrdersQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: uuidSchema.optional(),
    customer_id: uuidSchema.optional(),
    status: z.enum(ORDER_STATUSES).optional(),
  })
  .strict();

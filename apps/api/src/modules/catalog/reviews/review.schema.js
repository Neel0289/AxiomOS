import { z } from 'zod';
import { uuidSchema } from '@axiom/contracts';

export const createReviewSchema = z
  .object({
    customer_id: uuidSchema,
    rating: z.coerce.number().int().min(1, 'Rating must be between 1 and 5').max(5),
    comment: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

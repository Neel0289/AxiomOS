import { z } from 'zod';
import { uuidSchema } from '@axiom/contracts';

export const cartIdParamSchema = z.object({ cartId: uuidSchema }).strict();

export const cartItemParamsSchema = z
  .object({
    cartId: uuidSchema,
    itemId: uuidSchema,
  })
  .strict();

/**
 * Strictly forbids client-supplied `created_at`, `last_activity_at`, or `expires_at`.
 */
export const createCartSchema = z
  .object({
    customer_id: uuidSchema.nullable().optional(),
  })
  .strict();

export const addCartItemSchema = z
  .object({
    variant_id: uuidSchema,
    quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1').max(1000),
  })
  .strict();

export const updateCartItemSchema = z
  .object({
    quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1').max(1000),
  })
  .strict();

export const checkoutCartSchema = z
  .object({
    customer_id: uuidSchema,
    shipping_address_id: uuidSchema.nullable().optional(),
    discount_code: z.string().trim().toUpperCase().min(2).max(64).optional(),
  })
  .strict();

import { z } from 'zod';
import {
  PRODUCT_STATUSES,
  PRODUCT_TYPES,
  currencyCodeSchema,
  decimalMoneySchema,
  uuidSchema,
} from '@axiom/contracts';

export const productIdParamSchema = z.object({ productId: uuidSchema }).strict();

export const productVariantParamsSchema = z
  .object({
    productId: uuidSchema,
    variantId: uuidSchema,
  })
  .strict();

export const listProductsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: uuidSchema.optional(),
    category_id: uuidSchema.optional(),
    product_type: z.enum(PRODUCT_TYPES).optional(),
    status: z.enum(PRODUCT_STATUSES).optional(),
    q: z.string().trim().min(1).max(100).optional(),
    sort: z.enum(['name_asc', 'name_desc', 'id_asc']).default('id_asc'),
  })
  .strict();

export const createProductSchema = z
  .object({
    category_id: uuidSchema.nullable().optional(),
    sku: z.string().trim().min(1, 'SKU is required').max(100),
    name: z.string().trim().min(1, 'Product name is required').max(200),
    product_type: z.enum(PRODUCT_TYPES),
    status: z.enum(PRODUCT_STATUSES).default('active'),
    description: z.string().trim().max(4000).nullable().optional(),
  })
  .strict();

export const updateProductSchema = z
  .object({
    category_id: uuidSchema.nullable().optional(),
    sku: z.string().trim().min(1).max(100).optional(),
    name: z.string().trim().min(1).max(200).optional(),
    product_type: z.enum(PRODUCT_TYPES).optional(),
    status: z.enum(PRODUCT_STATUSES).optional(),
    description: z.string().trim().max(4000).nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

export const createVariantSchema = z
  .object({
    sku: z.string().trim().min(1, 'Variant SKU is required').max(100),
    attributes: z.record(z.unknown()).default({}),
    price: decimalMoneySchema,
    currency: currencyCodeSchema,
  })
  .strict();

export const updateVariantSchema = z
  .object({
    sku: z.string().trim().min(1).max(100).optional(),
    attributes: z.record(z.unknown()).optional(),
    price: decimalMoneySchema.optional(),
    currency: currencyCodeSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

export const scheduleVariantPriceSchema = z
  .object({
    amount: decimalMoneySchema,
    currency: currencyCodeSchema,
    effective_from: z
      .string()
      .datetime({ offset: true, message: 'Must be a valid ISO-8601 timestamp' }),
  })
  .strict();

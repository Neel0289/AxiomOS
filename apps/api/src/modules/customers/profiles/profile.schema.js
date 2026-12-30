import { z } from 'zod';
import { CUSTOMER_STATUSES, uuidSchema } from '@axiom/contracts';

const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Phone number is too short')
  .max(24, 'Phone number is too long')
  .regex(/^\+?[0-9][0-9\s\-().]{5,22}$/, 'Invalid phone number format');

export const customerIdParamSchema = z
  .object({
    customerId: uuidSchema,
  })
  .strict();

export const listCustomersQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: uuidSchema.optional(),
    status: z.enum(CUSTOMER_STATUSES).optional(),
    q: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const createCustomerSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Must be a valid email address').max(254),
    first_name: z.string().trim().min(1, 'First name is required').max(120),
    last_name: z.string().trim().min(1).max(120).nullable().optional(),
    phone: phoneSchema.nullable().optional(),
    status: z.enum(CUSTOMER_STATUSES).default('active'),
  })
  .strict();

export const updateCustomerSchema = z
  .object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email('Must be a valid email address')
      .max(254)
      .optional(),
    first_name: z.string().trim().min(1).max(120).optional(),
    last_name: z.string().trim().min(1).max(120).nullable().optional(),
    phone: phoneSchema.nullable().optional(),
    status: z.enum(CUSTOMER_STATUSES).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

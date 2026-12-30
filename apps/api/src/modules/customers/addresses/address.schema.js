import { z } from 'zod';
import { uuidSchema } from '@axiom/contracts';

const countryCodeSchema = z
  .string()
  .trim()
  .transform((val) => val.toUpperCase())
  .refine((val) => /^[A-Z]{2}$/.test(val), {
    message: 'country_code must be a 2-letter ISO country code (e.g. IN, US)',
  });

export const customerAddressParamsSchema = z
  .object({
    customerId: uuidSchema,
    addressId: uuidSchema,
  })
  .strict();

export const createAddressSchema = z
  .object({
    line1: z.string().trim().min(1, 'Street address line1 is required').max(250),
    city: z.string().trim().min(1, 'City is required').max(120),
    state: z.string().trim().min(1).max(120).nullable().optional(),
    postal_code: z.string().trim().min(2).max(20).nullable().optional(),
    country_code: countryCodeSchema,
  })
  .strict();

export const updateAddressSchema = z
  .object({
    line1: z.string().trim().min(1).max(250).optional(),
    city: z.string().trim().min(1).max(120).optional(),
    state: z.string().trim().min(1).max(120).nullable().optional(),
    postal_code: z.string().trim().min(2).max(20).nullable().optional(),
    country_code: countryCodeSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

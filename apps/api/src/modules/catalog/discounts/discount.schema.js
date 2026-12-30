import { z } from 'zod';
import { DISCOUNT_TYPES, decimalMoneySchema, uuidSchema } from '@axiom/contracts';

const positiveDecimalSchema = decimalMoneySchema.refine((val) => val !== '0.00', {
  message: 'Discount value must be greater than 0.00',
});

export const discountIdParamSchema = z.object({ discountId: uuidSchema }).strict();

export const createDiscountSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2, 'Discount code is required')
      .max(64)
      .regex(
        /^[A-Z0-9_-]+$/,
        'Discount code must contain only letters, numbers, hyphens, or underscores',
      ),
    type: z.enum(DISCOUNT_TYPES),
    value: positiveDecimalSchema,
    starts_at: z.string().datetime({ offset: true }).nullable().optional(),
    ends_at: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict()
  .refine(
    (data) => {
      if (data.type === 'percentage') {
        const [whole, frac = '00'] = data.value.split('.');
        const hundredths = Number(whole) * 100 + Number(frac);
        return hundredths <= 10000;
      }
      return true;
    },
    { message: 'Percentage discount value cannot exceed 100.00', path: ['value'] },
  )
  .refine(
    (data) => {
      if (data.starts_at && data.ends_at) {
        return new Date(data.ends_at).getTime() > new Date(data.starts_at).getTime();
      }
      return true;
    },
    { message: 'ends_at must be later than starts_at', path: ['ends_at'] },
  );

export const updateDiscountSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(64)
      .regex(/^[A-Z0-9_-]+$/)
      .optional(),
    type: z.enum(DISCOUNT_TYPES).optional(),
    value: positiveDecimalSchema.optional(),
    starts_at: z.string().datetime({ offset: true }).nullable().optional(),
    ends_at: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

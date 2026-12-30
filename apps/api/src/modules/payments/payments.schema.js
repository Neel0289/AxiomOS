import { z } from 'zod';
import { decimalMoneySchema, uuidSchema } from '@axiom/contracts';

export const paymentIntentIdParamSchema = z.object({ intentId: uuidSchema }).strict();
export const paymentIdParamSchema = z.object({ paymentId: uuidSchema }).strict();
export const refundIdParamSchema = z.object({ refundId: uuidSchema }).strict();
export const settlementIdParamSchema = z.object({ settlementId: uuidSchema }).strict();

export const webhookProviderParamSchema = z
  .object({
    provider: z.enum(['sandbox', 'razorpay', 'stripe']),
  })
  .strict();

/**
 * Client cannot specify final payment amount or currency — those are loaded
 * authoritatively from `orders` in PostgreSQL!
 */
export const createPaymentIntentSchema = z
  .object({
    gateway: z.enum(['sandbox', 'razorpay', 'stripe']).optional(),
  })
  .strict();

export const createRefundSchema = z
  .object({
    amount: decimalMoneySchema.refine((v) => v !== '0.00', {
      message: 'Refund amount must be greater than 0.00',
    }),
    return_id: uuidSchema.nullable().optional(),
  })
  .strict();

export const webhookEventBodySchema = z
  .object({
    event_id: z.string().trim().min(2).max(200),
    event_type: z.enum([
      'payment.succeeded',
      'payment.failed',
      'refund.succeeded',
      'refund.failed',
      'dispute.opened',
    ]),
    data: z.record(z.unknown()),
  })
  .strict();

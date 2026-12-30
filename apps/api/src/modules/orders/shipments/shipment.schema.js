import { z } from 'zod';
import { SHIPMENT_STATUSES, uuidSchema } from '@axiom/contracts';

export const shipmentIdParamSchema = z.object({ shipmentId: uuidSchema }).strict();

/**
 * Approved amendment: `carrier` is required & nonblank; `tracking_number` is optional at creation.
 */
export const createShipmentSchema = z
  .object({
    carrier: z.string().trim().min(1, 'Carrier is required').max(120),
    tracking_number: z.string().trim().min(1).max(120).nullable().optional(),
    items: z
      .array(
        z
          .object({
            order_item_id: uuidSchema,
            quantity: z.coerce.number().int().min(1).max(10000),
          })
          .strict(),
      )
      .min(1, 'At least one shipment item is required')
      .max(200),
  })
  .strict();

export const updateShipmentSchema = z
  .object({
    carrier: z.string().trim().min(1).max(120).optional(),
    tracking_number: z.string().trim().min(1).max(120).nullable().optional(),
    status: z.enum(SHIPMENT_STATUSES).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

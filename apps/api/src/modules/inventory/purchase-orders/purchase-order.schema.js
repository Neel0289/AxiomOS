import { z } from 'zod';
import { PURCHASE_ORDER_STATUSES, decimalMoneySchema, uuidSchema } from '@axiom/contracts';

export const purchaseOrderIdParamSchema = z.object({ purchaseOrderId: uuidSchema }).strict();

export const listPurchaseOrdersQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    status: z.enum(PURCHASE_ORDER_STATUSES).optional(),
    supplier_id: uuidSchema.optional(),
  })
  .strict();

export const createPurchaseOrderSchema = z
  .object({
    supplier_id: uuidSchema,
    warehouse_id: uuidSchema,
    items: z
      .array(
        z
          .object({
            variant_id: uuidSchema,
            quantity: z.coerce.number().int().min(1).max(100000),
            unit_cost: decimalMoneySchema,
          })
          .strict(),
      )
      .min(1, 'At least one purchase order item is required')
      .max(200),
  })
  .strict();

export const createGoodsReceiptSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            purchase_order_item_id: uuidSchema,
            quantity_received: z.coerce.number().int().min(1).max(100000),
          })
          .strict(),
      )
      .min(1, 'At least one received item is required')
      .max(200),
  })
  .strict();

import { z } from 'zod';
import { SUPPLIER_STATUSES, uuidSchema } from '@axiom/contracts';

export const supplierIdParamSchema = z.object({ supplierId: uuidSchema }).strict();

export const createSupplierSchema = z
  .object({
    name: z.string().trim().min(1, 'Supplier name is required').max(150),
    email: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
    status: z.enum(SUPPLIER_STATUSES).default('active'),
  })
  .strict();

export const updateSupplierSchema = z
  .object({
    name: z.string().trim().min(1).max(150).optional(),
    email: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
    status: z.enum(SUPPLIER_STATUSES).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

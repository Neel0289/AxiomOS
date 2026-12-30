import { z } from 'zod';
import { decimalMoneySchema, uuidSchema } from '@axiom/contracts';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

export const invoiceIdParamSchema = z.object({ invoiceId: uuidSchema }).strict();
export const billIdParamSchema = z.object({ billId: uuidSchema }).strict();
export const runIdParamSchema = z.object({ runId: uuidSchema }).strict();
export const exceptionIdParamSchema = z.object({ exceptionId: uuidSchema }).strict();

export const createInvoiceSchema = z
  .object({
    invoice_number: z.string().trim().min(2).max(64).optional(),
    due_at: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict();

export const allocateInvoicePaymentSchema = z
  .object({
    payment_id: uuidSchema,
    amount: decimalMoneySchema.refine((v) => v !== '0.00', {
      message: 'Allocation amount must be greater than 0.00',
    }),
  })
  .strict();

export const createCreditNoteSchema = z
  .object({
    amount: decimalMoneySchema.refine((v) => v !== '0.00', {
      message: 'Credit note amount must be greater than 0.00',
    }),
    refund_id: uuidSchema.nullable().optional(),
  })
  .strict();

export const createSupplierBillSchema = z
  .object({
    supplier_id: uuidSchema,
    purchase_order_id: uuidSchema.nullable().optional(),
    bill_number: z.string().trim().min(1).max(64),
    due_at: dateSchema,
    amount: decimalMoneySchema.refine((v) => v !== '0.00', {
      message: 'Bill amount must be greater than 0.00',
    }),
  })
  .strict();

export const allocateSupplierBillPaymentSchema = z
  .object({
    bank_transaction_id: uuidSchema.nullable().optional(),
    amount: decimalMoneySchema.refine((v) => v !== '0.00', {
      message: 'Payment amount must be greater than 0.00',
    }),
  })
  .strict();

export const createReconciliationRunSchema = z
  .object({
    source: z.string().trim().min(2).max(64).default('bank_settlement_exact_ref'),
  })
  .strict();

export const resolveExceptionSchema = z
  .object({
    status: z.enum(['resolved', 'ignored']).default('resolved'),
    resolution_note: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

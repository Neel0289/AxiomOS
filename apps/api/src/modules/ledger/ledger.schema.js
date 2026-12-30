import { z } from 'zod';
import {
  ACCOUNT_TYPES,
  currencyCodeSchema,
  decimalMoneySchema,
  uuidSchema,
} from '@axiom/contracts';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

const signedMoneySchema = z
  .string()
  .trim()
  .regex(/^-?\d{1,16}(\.\d{1,2})?$/, 'Must be a valid decimal string with up to 2 decimals')
  .transform((val) => {
    const neg = val.startsWith('-');
    const abs = neg ? val.slice(1) : val;
    const [whole, frac = ''] = abs.split('.');
    return `${neg ? '-' : ''}${whole.replace(/^0+(?=\d)/, '')}.${frac.padEnd(2, '0')}`;
  });

export const accountIdParamSchema = z.object({ accountId: uuidSchema }).strict();
export const periodIdParamSchema = z.object({ periodId: uuidSchema }).strict();
export const entryIdParamSchema = z.object({ entryId: uuidSchema }).strict();
export const expenseIdParamSchema = z.object({ expenseId: uuidSchema }).strict();
export const bankAccountIdParamSchema = z.object({ bankAccountId: uuidSchema }).strict();

export const createAccountSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(64)
      .regex(/^[A-Z0-9_-]+$/),
    name: z.string().trim().min(1).max(150),
    account_type: z.enum(ACCOUNT_TYPES),
    parent_id: uuidSchema.nullable().optional(),
    is_active: z.boolean().default(true),
  })
  .strict();

export const updateAccountSchema = z
  .object({
    name: z.string().trim().min(1).max(150).optional(),
    parent_id: uuidSchema.nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one updatable field must be provided',
  });

export const createPeriodSchema = z
  .object({
    starts_on: dateSchema,
    ends_on: dateSchema,
  })
  .strict()
  .refine((d) => d.ends_on >= d.starts_on, {
    message: 'ends_on must be on or after starts_on',
    path: ['ends_on'],
  });

const journalLineSchema = z
  .object({
    account_id: uuidSchema,
    debit: decimalMoneySchema.default('0.00'),
    credit: decimalMoneySchema.default('0.00'),
    currency: currencyCodeSchema,
  })
  .strict()
  .refine((l) => (l.debit !== '0.00') !== (l.credit !== '0.00'), {
    message: 'Each journal line must have strictly one positive debit or credit amount',
  });

export const createJournalEntrySchema = z
  .object({
    period_id: uuidSchema,
    source_type: z.string().trim().min(1).max(64),
    source_id: uuidSchema.nullable().optional(),
    lines: z.array(journalLineSchema).min(2, 'Journal entry requires at least 2 lines').max(500),
  })
  .strict();

export const reverseJournalEntrySchema = z
  .object({
    period_id: uuidSchema.optional(),
  })
  .strict();

export const createExpenseCategorySchema = z
  .object({
    name: z.string().trim().min(1).max(150),
    parent_id: uuidSchema.nullable().optional(),
  })
  .strict();

export const createExpenseSchema = z
  .object({
    category_id: uuidSchema,
    supplier_id: uuidSchema.nullable().optional(),
    amount: decimalMoneySchema.refine((v) => v !== '0.00', {
      message: 'Expense amount must be greater than 0.00',
    }),
    currency: currencyCodeSchema,
  })
  .strict();

export const createBudgetSchema = z
  .object({
    account_id: uuidSchema,
    period_id: uuidSchema,
    allocated_amount: decimalMoneySchema,
  })
  .strict();

export const createBankAccountSchema = z
  .object({
    financial_account_id: uuidSchema,
    bank_name: z.string().trim().min(1).max(150),
    masked_number: z.string().trim().min(4).max(32),
    currency: currencyCodeSchema,
  })
  .strict();

export const importBankTransactionsSchema = z
  .object({
    transactions: z
      .array(
        z
          .object({
            external_reference: z.string().trim().min(1).max(120).nullable().optional(),
            amount: signedMoneySchema,
            booked_on: dateSchema,
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict();

export const createTaxRateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    percentage: z
      .string()
      .trim()
      .regex(/^\d{1,3}(\.\d{1,4})?$/, 'Must be a valid percentage string (0 to 100)')
      .refine((v) => Number(v) >= 0 && Number(v) <= 100, {
        message: 'percentage must be between 0 and 100',
      }),
    jurisdiction: z.string().trim().min(1).max(120),
    valid_from: dateSchema,
  })
  .strict();

export const reportQuerySchema = z
  .object({
    period_id: uuidSchema.optional(),
    currency: currencyCodeSchema.optional(),
  })
  .strict();

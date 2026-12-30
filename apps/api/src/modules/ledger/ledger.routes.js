import { Router } from 'express';
import { ProvisionalPermissions, paginationQuerySchema } from '@axiom/contracts';
import { requireTenantPermission } from '../../middleware/authorize.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  accountIdParamSchema,
  bankAccountIdParamSchema,
  createAccountSchema,
  createBankAccountSchema,
  createBudgetSchema,
  createExpenseCategorySchema,
  createExpenseSchema,
  createJournalEntrySchema,
  createPeriodSchema,
  createTaxRateSchema,
  entryIdParamSchema,
  expenseIdParamSchema,
  importBankTransactionsSchema,
  periodIdParamSchema,
  reportQuerySchema,
  reverseJournalEntrySchema,
  updateAccountSchema,
} from './ledger.schema.js';

/**
 * Mounts all 27 Phase 7 Ledger endpoints (AX-090 through AX-116) under `/api/v1`.
 */
export function createLedgerRouter({ authenticate, resolveTenant, controller }) {
  const router = Router();
  const read = requireTenantPermission(ProvisionalPermissions.LEDGER_READ);
  const write = requireTenantPermission(ProvisionalPermissions.LEDGER_WRITE);
  const post = requireTenantPermission(ProvisionalPermissions.LEDGER_POST);
  const reports = requireTenantPermission(ProvisionalPermissions.REPORTS_READ);

  // Accounts (AX-090..AX-092)
  router.get(
    '/financial-accounts',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listAccounts,
  );
  router.post(
    '/financial-accounts',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ body: createAccountSchema }),
    controller.createAccount,
  );
  router.patch(
    '/financial-accounts/:accountId',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ params: accountIdParamSchema, body: updateAccountSchema }),
    controller.updateAccount,
  );

  // Periods (AX-093..AX-095)
  router.get(
    '/accounting-periods',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listPeriods,
  );
  router.post(
    '/accounting-periods',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ body: createPeriodSchema }),
    controller.createPeriod,
  );
  router.post(
    '/accounting-periods/:periodId/close',
    authenticate,
    resolveTenant,
    post,
    validateRequest({ params: periodIdParamSchema }),
    controller.closePeriod,
  );

  // Journal Entries (AX-096..AX-100)
  router.get(
    '/journal-entries',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listJournalEntries,
  );
  router.post(
    '/journal-entries',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ body: createJournalEntrySchema }),
    controller.createJournalDraft,
  );
  router.get(
    '/journal-entries/:entryId',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ params: entryIdParamSchema }),
    controller.getJournalEntry,
  );
  router.post(
    '/journal-entries/:entryId/post',
    authenticate,
    resolveTenant,
    post,
    validateRequest({ params: entryIdParamSchema }),
    controller.postJournalEntry,
  );
  router.post(
    '/journal-entries/:entryId/reverse',
    authenticate,
    resolveTenant,
    post,
    validateRequest({ params: entryIdParamSchema, body: reverseJournalEntrySchema }),
    controller.reverseJournalEntry,
  );

  // Expenses & Categories (AX-101..AX-105)
  router.get(
    '/expenses',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listExpenses,
  );
  router.post(
    '/expenses',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ body: createExpenseSchema }),
    controller.createExpense,
  );
  router.post(
    '/expenses/:expenseId/approve',
    authenticate,
    resolveTenant,
    post,
    validateRequest({ params: expenseIdParamSchema }),
    controller.approveExpense,
  );
  router.get(
    '/expense-categories',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listExpenseCategories,
  );
  router.post(
    '/expense-categories',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ body: createExpenseCategorySchema }),
    controller.createExpenseCategory,
  );

  // Budgets (AX-106..AX-107)
  router.get(
    '/budgets',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listBudgets,
  );
  router.post(
    '/budgets',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ body: createBudgetSchema }),
    controller.setBudget,
  );

  // Bank Accounts & Transactions (AX-108..AX-111)
  router.get(
    '/bank-accounts',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listBankAccounts,
  );
  router.post(
    '/bank-accounts',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ body: createBankAccountSchema }),
    controller.createBankAccount,
  );
  router.get(
    '/bank-transactions',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listBankTransactions,
  );
  router.post(
    '/bank-accounts/:bankAccountId/transactions/import',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ params: bankAccountIdParamSchema, body: importBankTransactionsSchema }),
    controller.importBankTransactions,
  );

  // Taxes (AX-112..AX-114)
  router.get(
    '/tax-rates',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listTaxRates,
  );
  router.post(
    '/tax-rates',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ body: createTaxRateSchema }),
    controller.createTaxRate,
  );
  router.get(
    '/tax-records',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listTaxRecords,
  );

  // Reports (AX-115..AX-116)
  router.get(
    '/reports/account-balances',
    authenticate,
    resolveTenant,
    reports,
    validateRequest({ query: reportQuerySchema }),
    controller.getAccountBalances,
  );
  router.get(
    '/reports/profit-loss',
    authenticate,
    resolveTenant,
    reports,
    validateRequest({ query: reportQuerySchema }),
    controller.getProfitLoss,
  );

  return router;
}

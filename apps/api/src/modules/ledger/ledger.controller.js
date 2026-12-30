import { okEnvelope } from '@axiom/contracts';

export function createLedgerController(ledgerService) {
  return {
    listAccounts: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.listAccounts({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    createAccount: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await ledgerService.createAccount({
              tenant: req.tenant,
              auth: req.auth,
              requestId: req.requestId,
              body: req.validatedBody,
            }),
            req.requestId,
          ),
        ),
    updateAccount: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.updateAccount({
              tenant: req.tenant,
              accountId: req.validatedParams.accountId,
              body: req.validatedBody,
            }),
            req.requestId,
          ),
        ),

    listPeriods: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.listPeriods({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    createPeriod: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await ledgerService.createPeriod({ tenant: req.tenant, ...req.validatedBody }),
            req.requestId,
          ),
        ),
    closePeriod: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await ledgerService.closePeriod({
              tenant: req.tenant,
              auth: req.auth,
              requestId: req.requestId,
              periodId: req.validatedParams.periodId,
            }),
            req.requestId,
          ),
        ),

    listJournalEntries: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.listJournalEntries({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    getJournalEntry: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.getJournalEntry({
              tenant: req.tenant,
              entryId: req.validatedParams.entryId,
            }),
            req.requestId,
          ),
        ),
    createJournalDraft: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await ledgerService.createJournalDraft({
              tenant: req.tenant,
              auth: req.auth,
              requestId: req.requestId,
              ...req.validatedBody,
            }),
            req.requestId,
          ),
        ),
    postJournalEntry: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.postJournalEntry({
              tenant: req.tenant,
              auth: req.auth,
              requestId: req.requestId,
              entryId: req.validatedParams.entryId,
            }),
            req.requestId,
          ),
        ),
    reverseJournalEntry: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.reverseJournalEntry({
              tenant: req.tenant,
              auth: req.auth,
              requestId: req.requestId,
              entryId: req.validatedParams.entryId,
              ...req.validatedBody,
            }),
            req.requestId,
          ),
        ),

    listExpenses: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.listExpenses({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    createExpense: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await ledgerService.createExpense({ tenant: req.tenant, ...req.validatedBody }),
            req.requestId,
          ),
        ),
    approveExpense: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.approveExpense({
              tenant: req.tenant,
              auth: req.auth,
              requestId: req.requestId,
              expenseId: req.validatedParams.expenseId,
            }),
            req.requestId,
          ),
        ),
    listExpenseCategories: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.listExpenseCategories({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    createExpenseCategory: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await ledgerService.createExpenseCategory({ tenant: req.tenant, ...req.validatedBody }),
            req.requestId,
          ),
        ),

    listBudgets: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.listBudgets({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    setBudget: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await ledgerService.setBudget({ tenant: req.tenant, ...req.validatedBody }),
            req.requestId,
          ),
        ),

    listBankAccounts: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.listBankAccounts({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    createBankAccount: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await ledgerService.createBankAccount({ tenant: req.tenant, ...req.validatedBody }),
            req.requestId,
          ),
        ),
    listBankTransactions: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.listBankTransactions({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    importBankTransactions: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await ledgerService.importBankTransactions({
              tenant: req.tenant,
              bankAccountId: req.validatedParams.bankAccountId,
              ...req.validatedBody,
            }),
            req.requestId,
          ),
        ),

    listTaxRates: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.listTaxRates({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    createTaxRate: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await ledgerService.createTaxRate({ tenant: req.tenant, ...req.validatedBody }),
            req.requestId,
          ),
        ),
    listTaxRecords: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.listTaxRecords({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),

    getAccountBalances: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.getAccountBalances({ tenant: req.tenant, ...req.validatedQuery }),
            req.requestId,
          ),
        ),
    getProfitLoss: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await ledgerService.getProfitLoss({ tenant: req.tenant, ...req.validatedQuery }),
            req.requestId,
          ),
        ),
  };
}

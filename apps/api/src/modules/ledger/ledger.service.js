import {
  BusinessRuleError,
  ConflictError,
  ErrorCodes,
  NotFoundError,
  fromMinorUnits,
  toMinorUnits,
} from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import {
  toAccountDto,
  toBankAccountDto,
  toBankTxDto,
  toBudgetDto,
  toExpenseDto,
  toJournalEntryDto,
  toPeriodDto,
  toTaxRateDto,
  toTaxRecordDto,
} from './ledger.dto.js';

/**
 * Verify double-entry balance per currency using exact BigInt minor units.
 * Throws 422 JOURNAL_UNBALANCED if total debits !== total credits for ANY currency.
 */
function assertBalancedLines(lines) {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new BusinessRuleError(
      'Journal entry must contain at least 2 lines',
      ErrorCodes.JOURNAL_UNBALANCED,
    );
  }
  const totalsByCurrency = new Map();
  for (const line of lines) {
    const curr = String(line.currency).trim().toUpperCase();
    const debitMinor = toMinorUnits(line.debit);
    const creditMinor = toMinorUnits(line.credit);
    if (debitMinor > 0n === creditMinor > 0n) {
      throw new BusinessRuleError(
        'Each journal line must have strictly one positive debit or credit',
        ErrorCodes.JOURNAL_UNBALANCED,
      );
    }
    const acc = totalsByCurrency.get(curr) || { debit: 0n, credit: 0n };
    acc.debit += debitMinor;
    acc.credit += creditMinor;
    totalsByCurrency.set(curr, acc);
  }

  for (const [curr, totals] of totalsByCurrency.entries()) {
    if (totals.debit !== totals.credit) {
      throw new BusinessRuleError(
        `Journal entry is unbalanced for currency ${curr}: debits=${fromMinorUnits(totals.debit)}, credits=${fromMinorUnits(totals.credit)}`,
        ErrorCodes.JOURNAL_UNBALANCED,
      );
    }
  }
}

/**
 * Double-entry Financial Accounting & Ledger Service (AX-090..AX-116).
 */
export function createLedgerService({ pool, ledgerRepo, supplierRepo, auditRecorder }) {
  return {
    // --- Accounts (AX-090..AX-092) ---
    async listAccounts({ tenant, limit = 100 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        ledgerRepo.listAccounts(c, limit),
      );
      return rows.map(toAccountDto);
    },
    async createAccount({ tenant, auth, requestId, body }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const dup = await ledgerRepo.findAccountByCode(c, body.code);
        if (dup) throw new ConflictError('A financial account with this code already exists');
        if (body.parent_id) {
          const parent = await ledgerRepo.findAccountById(c, body.parent_id);
          if (!parent) throw new BusinessRuleError('Parent account not found');
        }
        return ledgerRepo.createAccount(c, {
          code: body.code,
          name: body.name,
          accountType: body.account_type,
          parentId: body.parent_id ?? null,
          isActive: body.is_active,
        });
      });
      auditRecorder?.record?.({
        action: 'financial_account.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'financial_account',
        resource_id: created.id,
        request_id: requestId,
      });
      return toAccountDto(created);
    },
    async updateAccount({ tenant, accountId, body }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const existing = await ledgerRepo.findAccountById(c, accountId);
        if (!existing) throw new NotFoundError('Financial account not found');
        const hasParentId = Object.prototype.hasOwnProperty.call(body, 'parent_id');
        if (hasParentId && body.parent_id === accountId) {
          throw new BusinessRuleError('Account cannot be its own parent');
        }
        return ledgerRepo.updateAccount(c, accountId, {
          name: body.name,
          hasParentId,
          parentId: body.parent_id,
          isActive: body.is_active,
        });
      });
      return toAccountDto(updated);
    },

    // --- Accounting Periods (AX-093..AX-095) ---
    async listPeriods({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        ledgerRepo.listPeriods(c, limit),
      );
      return rows.map(toPeriodDto);
    },
    async createPeriod({ tenant, starts_on, ends_on }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        ledgerRepo.createPeriod(c, { startsOn: starts_on, endsOn: ends_on }),
      );
      return toPeriodDto(created);
    },
    async closePeriod({ tenant, auth, requestId, periodId }) {
      const closed = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const period = await ledgerRepo.findPeriodByIdForUpdate(c, periodId);
        if (!period) throw new NotFoundError('Accounting period not found');
        if (period.status === 'closed') {
          throw new ConflictError('Accounting period is already closed', ErrorCodes.PERIOD_CLOSED);
        }

        const entries = await ledgerRepo.listEntriesByPeriod(c, periodId);
        const draftCount = entries.filter((e) => e.status === 'draft').length;
        if (draftCount > 0) {
          throw new ConflictError(
            `Cannot close period with ${draftCount} unposted draft journal entries`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }

        // Verify every posted entry in period balances cleanly
        const lines = await ledgerRepo.listLinesByEntryIds(
          c,
          entries.map((e) => e.id),
        );
        const linesByEntry = new Map();
        for (const l of lines) {
          if (!linesByEntry.has(l.journal_entry_id)) linesByEntry.set(l.journal_entry_id, []);
          linesByEntry.get(l.journal_entry_id).push(l);
        }
        for (const e of entries) {
          assertBalancedLines(linesByEntry.get(e.id) || []);
        }
        return ledgerRepo.closePeriod(c, periodId);
      });

      auditRecorder?.record?.({
        action: 'accounting_period.closed',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'accounting_period',
        resource_id: closed.id,
        request_id: requestId,
      });
      return toPeriodDto(closed);
    },

    // --- Journal Entries (AX-096..AX-100) ---
    async listJournalEntries({ tenant, limit = 50 }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const entries = await ledgerRepo.listEntries(c, limit);
        const lines = await ledgerRepo.listLinesByEntryIds(
          c,
          entries.map((e) => e.id),
        );
        const byEntry = new Map();
        for (const l of lines) {
          if (!byEntry.has(l.journal_entry_id)) byEntry.set(l.journal_entry_id, []);
          byEntry.get(l.journal_entry_id).push(l);
        }
        return entries.map((e) => toJournalEntryDto(e, byEntry.get(e.id) || []));
      });
    },
    async getJournalEntry({ tenant, entryId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const entry = await ledgerRepo.findEntryById(c, entryId);
        if (!entry) throw new NotFoundError('Journal entry not found');
        const lines = await ledgerRepo.listLinesByEntryIds(c, [entryId]);
        return toJournalEntryDto(entry, lines);
      });
    },
    async createJournalDraft({
      tenant,
      auth,
      requestId,
      period_id,
      source_type,
      source_id,
      lines,
    }) {
      assertBalancedLines(lines);
      const dto = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const period = await ledgerRepo.findPeriodByIdForUpdate(c, period_id);
        if (!period) throw new BusinessRuleError('Accounting period not found');
        if (period.status !== 'open') {
          throw new ConflictError(
            'Cannot create entries in a closed period',
            ErrorCodes.PERIOD_CLOSED,
          );
        }
        for (const l of lines) {
          const acc = await ledgerRepo.findAccountById(c, l.account_id);
          if (!acc) throw new BusinessRuleError(`Financial account ${l.account_id} not found`);
          if (!acc.is_active) {
            throw new BusinessRuleError(
              `Financial account ${acc.code} is inactive`,
              ErrorCodes.ACCOUNT_INACTIVE,
            );
          }
        }
        const entry = await ledgerRepo.createEntry(c, {
          periodId: period_id,
          sourceType: source_type,
          sourceId: source_id ?? null,
          status: 'draft',
        });
        const createdLines = [];
        for (const l of lines) {
          createdLines.push(
            await ledgerRepo.createLine(c, {
              entryId: entry.id,
              accountId: l.account_id,
              debit: l.debit,
              credit: l.credit,
              currency: l.currency,
            }),
          );
        }
        return toJournalEntryDto(entry, createdLines);
      });
      auditRecorder?.record?.({
        action: 'journal_entry.draft_created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'journal_entry',
        resource_id: dto.id,
        request_id: requestId,
      });
      return dto;
    },
    async postJournalEntry({ tenant, auth, requestId, entryId }) {
      const dto = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const entry = await ledgerRepo.findEntryByIdForUpdate(c, entryId);
        if (!entry) throw new NotFoundError('Journal entry not found');
        if (entry.status !== 'draft') {
          throw new ConflictError(
            `Journal entry in status '${entry.status}' cannot be posted`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        const period = await ledgerRepo.findPeriodByIdForUpdate(c, entry.period_id);
        if (!period || period.status !== 'open') {
          throw new ConflictError(
            'Cannot post into a closed accounting period',
            ErrorCodes.PERIOD_CLOSED,
          );
        }
        const lines = await ledgerRepo.listLinesByEntryIds(c, [entryId]);
        assertBalancedLines(lines);
        const posted = await ledgerRepo.updateEntryStatus(c, entryId, 'posted', true);
        return toJournalEntryDto(posted, lines);
      });
      auditRecorder?.record?.({
        action: 'journal_entry.posted',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'journal_entry',
        resource_id: dto.id,
        request_id: requestId,
      });
      return dto;
    },
    async reverseJournalEntry({ tenant, auth, requestId, entryId, period_id: targetPeriodId }) {
      const dto = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const original = await ledgerRepo.findEntryByIdForUpdate(c, entryId);
        if (!original) throw new NotFoundError('Journal entry not found');
        if (original.status !== 'posted') {
          throw new ConflictError(
            'Only posted journal entries can be reversed',
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        const periodId = targetPeriodId ?? original.period_id;
        const period = await ledgerRepo.findPeriodByIdForUpdate(c, periodId);
        if (!period || period.status !== 'open') {
          throw new ConflictError(
            'Reversing entry must be posted into an open accounting period',
            ErrorCodes.PERIOD_CLOSED,
          );
        }
        const origLines = await ledgerRepo.listLinesByEntryIds(c, [entryId]);
        assertBalancedLines(origLines);

        const reversal = await ledgerRepo.createEntry(c, {
          periodId,
          sourceType: 'reversal',
          sourceId: original.id,
          status: 'posted',
          postedAt: new Date().toISOString(),
        });
        const reversedLines = [];
        for (const l of origLines) {
          reversedLines.push(
            await ledgerRepo.createLine(c, {
              entryId: reversal.id,
              accountId: l.account_id,
              debit: fromMinorUnits(toMinorUnits(l.credit)),
              credit: fromMinorUnits(toMinorUnits(l.debit)),
              currency: String(l.currency).trim(),
            }),
          );
        }
        await ledgerRepo.updateEntryStatus(c, original.id, 'reversed', false);
        return toJournalEntryDto(reversal, reversedLines);
      });
      auditRecorder?.record?.({
        action: 'journal_entry.reversed',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'journal_entry',
        resource_id: dto.id,
        request_id: requestId,
      });
      return dto;
    },

    // --- Expenses & Categories (AX-101..AX-105) ---
    async listExpenseCategories({ tenant, limit = 50 }) {
      return withTenantTransaction(pool, tenant.schema_name, (c) =>
        ledgerRepo.listExpenseCategories(c, limit),
      );
    },
    async createExpenseCategory({ tenant, name, parent_id }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        if (parent_id) {
          const parent = await ledgerRepo.findExpenseCategoryById(c, parent_id);
          if (!parent) throw new BusinessRuleError('Parent expense category not found');
        }
        return ledgerRepo.createExpenseCategory(c, { name, parentId: parent_id ?? null });
      });
    },
    async listExpenses({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        ledgerRepo.listExpenses(c, limit),
      );
      return rows.map(toExpenseDto);
    },
    async createExpense({ tenant, category_id, supplier_id, amount, currency }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const cat = await ledgerRepo.findExpenseCategoryById(c, category_id);
        if (!cat) throw new BusinessRuleError('Expense category not found');
        if (supplier_id && supplierRepo) {
          const sup = await supplierRepo.findById(c, supplier_id);
          if (!sup) throw new BusinessRuleError('Supplier not found');
        }
        return ledgerRepo.createExpense(c, {
          categoryId: category_id,
          supplierId: supplier_id ?? null,
          amount,
          currency,
        });
      });
      return toExpenseDto(created);
    },
    async approveExpense({ tenant, auth, requestId, expenseId }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const exp = await ledgerRepo.findExpenseByIdForUpdate(c, expenseId);
        if (!exp) throw new NotFoundError('Expense not found');
        if (exp.status !== 'pending') {
          throw new ConflictError(
            `Expense in status '${exp.status}' cannot be approved`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        return ledgerRepo.approveExpense(c, expenseId);
      });
      auditRecorder?.record?.({
        action: 'expense.approved',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'expense',
        resource_id: updated.id,
        request_id: requestId,
      });
      return toExpenseDto(updated);
    },

    // --- Budgets (AX-106..AX-107) ---
    async listBudgets({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        ledgerRepo.listBudgets(c, limit),
      );
      return rows.map(toBudgetDto);
    },
    async setBudget({ tenant, account_id, period_id, allocated_amount }) {
      const saved = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const acc = await ledgerRepo.findAccountById(c, account_id);
        if (!acc) throw new BusinessRuleError('Financial account not found');
        const period = await ledgerRepo.findPeriodById(c, period_id);
        if (!period) throw new BusinessRuleError('Accounting period not found');
        return ledgerRepo.upsertBudget(c, {
          accountId: account_id,
          periodId: period_id,
          allocatedAmount: allocated_amount,
        });
      });
      return toBudgetDto(saved);
    },

    // --- Bank Accounts & Transactions (AX-108..AX-111) ---
    async listBankAccounts({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        ledgerRepo.listBankAccounts(c, limit),
      );
      return rows.map(toBankAccountDto);
    },
    async createBankAccount({ tenant, financial_account_id, bank_name, masked_number, currency }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const acc = await ledgerRepo.findAccountById(c, financial_account_id);
        if (!acc) throw new BusinessRuleError('Linked financial account not found');
        return ledgerRepo.createBankAccount(c, {
          financialAccountId: financial_account_id,
          bankName: bank_name,
          maskedNumber: masked_number,
          currency,
        });
      });
      return toBankAccountDto(created);
    },
    async listBankTransactions({ tenant, limit = 100 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        ledgerRepo.listBankTransactions(c, limit),
      );
      return rows.map(toBankTxDto);
    },
    async importBankTransactions({ tenant, bankAccountId, transactions }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const ba = await ledgerRepo.findBankAccountById(c, bankAccountId);
        if (!ba) throw new NotFoundError('Bank account not found');
        const imported = [];
        let skippedDuplicates = 0;
        for (const tx of transactions) {
          const inserted = await ledgerRepo.insertBankTransactionIfNew(c, {
            bankAccountId,
            externalReference: tx.external_reference ?? null,
            amount: tx.amount,
            bookedOn: tx.booked_on,
          });
          if (inserted) imported.push(toBankTxDto(inserted));
          else skippedDuplicates += 1;
        }
        return {
          imported_count: imported.length,
          skipped_duplicates: skippedDuplicates,
          items: imported,
        };
      });
    },

    // --- Taxes (AX-112..AX-114) ---
    async listTaxRates({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        ledgerRepo.listTaxRates(c, limit),
      );
      return rows.map(toTaxRateDto);
    },
    async createTaxRate({ tenant, name, percentage, jurisdiction, valid_from }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        ledgerRepo.createTaxRate(c, { name, percentage, jurisdiction, validFrom: valid_from }),
      );
      return toTaxRateDto(created);
    },
    async listTaxRecords({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        ledgerRepo.listTaxRecords(c, limit),
      );
      return rows.map(toTaxRecordDto);
    },

    // --- Reports (AX-115..AX-116) — strictly authoritative BigInt sums from posted lines ---
    async getAccountBalances({ tenant, period_id, currency }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const rows = await ledgerRepo.listPostedLinesForReport(c, {
          periodId: period_id,
          currency,
        });
        const map = new Map();
        for (const r of rows) {
          const curr = String(r.currency).trim();
          const key = `${r.account_id}:${curr}`;
          if (!map.has(key)) {
            map.set(key, {
              account_id: r.account_id,
              account_code: r.account_code,
              account_name: r.account_name,
              account_type: r.account_type,
              currency: curr,
              debitMinor: 0n,
              creditMinor: 0n,
            });
          }
          const entry = map.get(key);
          entry.debitMinor += toMinorUnits(r.debit);
          entry.creditMinor += toMinorUnits(r.credit);
        }
        return [...map.values()].map((e) => ({
          account_id: e.account_id,
          account_code: e.account_code,
          account_name: e.account_name,
          account_type: e.account_type,
          currency: e.currency,
          total_debit: fromMinorUnits(e.debitMinor),
          total_credit: fromMinorUnits(e.creditMinor),
          net_balance: fromMinorUnits(e.debitMinor - e.creditMinor),
        }));
      });
    },
    async getProfitLoss({ tenant, period_id, currency }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const rows = await ledgerRepo.listPostedLinesForReport(c, {
          periodId: period_id,
          currency,
        });
        const byCurrency = new Map();
        for (const r of rows) {
          if (!['revenue', 'expense'].includes(r.account_type)) continue;
          const curr = String(r.currency).trim();
          if (!byCurrency.has(curr)) {
            byCurrency.set(curr, { revenueMinor: 0n, expenseMinor: 0n });
          }
          const bucket = byCurrency.get(curr);
          const debitMinor = toMinorUnits(r.debit);
          const creditMinor = toMinorUnits(r.credit);
          if (r.account_type === 'revenue') {
            bucket.revenueMinor += creditMinor - debitMinor;
          } else {
            bucket.expenseMinor += debitMinor - creditMinor;
          }
        }
        return [...byCurrency.entries()].map(([curr, b]) => ({
          currency: curr,
          total_revenue: fromMinorUnits(b.revenueMinor),
          total_expense: fromMinorUnits(b.expenseMinor),
          net_income: fromMinorUnits(b.revenueMinor - b.expenseMinor),
        }));
      });
    },
  };
}

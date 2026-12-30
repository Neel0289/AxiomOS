export function createLedgerRepository() {
  return {
    // Accounts
    async listAccounts(client, limit) {
      const res = await client.query(
        `SELECT id, code, name, account_type, parent_id, is_active
         FROM financial_accounts ORDER BY code ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findAccountById(client, id) {
      const res = await client.query(
        `SELECT id, code, name, account_type, parent_id, is_active
         FROM financial_accounts WHERE id = $1 LIMIT 1`,
        [id],
      );
      return res.rows[0] || null;
    },
    async findAccountByCode(client, code) {
      const res = await client.query(
        `SELECT id, code FROM financial_accounts WHERE upper(code) = upper($1) LIMIT 1`,
        [code],
      );
      return res.rows[0] || null;
    },
    async createAccount(client, { code, name, accountType, parentId, isActive }) {
      const res = await client.query(
        `INSERT INTO financial_accounts (code, name, account_type, parent_id, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, code, name, account_type, parent_id, is_active`,
        [code, name, accountType, parentId ?? null, isActive],
      );
      return res.rows[0];
    },
    async updateAccount(client, id, patch) {
      const fields = [];
      const values = [id];
      if (patch.name !== undefined) {
        values.push(patch.name);
        fields.push(`name = $${values.length}`);
      }
      if (patch.hasParentId) {
        values.push(patch.parentId ?? null);
        fields.push(`parent_id = $${values.length}`);
      }
      if (patch.isActive !== undefined) {
        values.push(patch.isActive);
        fields.push(`is_active = $${values.length}`);
      }
      const res = await client.query(
        `UPDATE financial_accounts SET ${fields.join(', ')} WHERE id = $1
         RETURNING id, code, name, account_type, parent_id, is_active`,
        values,
      );
      return res.rows[0] || null;
    },

    // Accounting periods
    async listPeriods(client, limit) {
      const res = await client.query(
        `SELECT id, starts_on, ends_on, status, closed_at
         FROM accounting_periods ORDER BY starts_on DESC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findPeriodById(client, id) {
      const res = await client.query(
        `SELECT id, starts_on, ends_on, status, closed_at FROM accounting_periods WHERE id = $1 LIMIT 1`,
        [id],
      );
      return res.rows[0] || null;
    },
    async findPeriodByIdForUpdate(client, id) {
      const res = await client.query(
        `SELECT id, starts_on, ends_on, status, closed_at FROM accounting_periods WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return res.rows[0] || null;
    },
    async createPeriod(client, { startsOn, endsOn }) {
      const res = await client.query(
        `INSERT INTO accounting_periods (starts_on, ends_on, status, closed_at)
         VALUES ($1::date, $2::date, 'open', NULL)
         RETURNING id, starts_on, ends_on, status, closed_at`,
        [startsOn, endsOn],
      );
      return res.rows[0];
    },
    async closePeriod(client, id) {
      const res = await client.query(
        `UPDATE accounting_periods SET status = 'closed', closed_at = now()
         WHERE id = $1 AND status = 'open'
         RETURNING id, starts_on, ends_on, status, closed_at`,
        [id],
      );
      return res.rows[0] || null;
    },

    // Journals & Lines
    async listEntries(client, limit) {
      const res = await client.query(
        `SELECT id, period_id, source_type, source_id, status, posted_at
         FROM journal_entries ORDER BY posted_at DESC NULLS LAST, id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async listEntriesByPeriod(client, periodId) {
      const res = await client.query(
        `SELECT id, period_id, source_type, source_id, status, posted_at
         FROM journal_entries WHERE period_id = $1`,
        [periodId],
      );
      return res.rows;
    },
    async findEntryById(client, id) {
      const res = await client.query(
        `SELECT id, period_id, source_type, source_id, status, posted_at
         FROM journal_entries WHERE id = $1 LIMIT 1`,
        [id],
      );
      return res.rows[0] || null;
    },
    async findEntryByIdForUpdate(client, id) {
      const res = await client.query(
        `SELECT id, period_id, source_type, source_id, status, posted_at
         FROM journal_entries WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return res.rows[0] || null;
    },
    async createEntry(
      client,
      { periodId, sourceType, sourceId, status = 'draft', postedAt = null },
    ) {
      const res = await client.query(
        `INSERT INTO journal_entries (period_id, source_type, source_id, status, posted_at)
         VALUES ($1, $2, $3, $4, $5::timestamptz)
         RETURNING id, period_id, source_type, source_id, status, posted_at`,
        [periodId, sourceType, sourceId ?? null, status, postedAt],
      );
      return res.rows[0];
    },
    async updateEntryStatus(client, id, status, posted = false) {
      const res = await client.query(
        `UPDATE journal_entries
         SET status = $2, posted_at = CASE WHEN $3 THEN now() ELSE posted_at END
         WHERE id = $1
         RETURNING id, period_id, source_type, source_id, status, posted_at`,
        [id, status, posted],
      );
      return res.rows[0] || null;
    },
    async createLine(client, { entryId, accountId, debit, credit, currency }) {
      const res = await client.query(
        `INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, currency)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, journal_entry_id, account_id, debit, credit, currency`,
        [entryId, accountId, debit, credit, currency],
      );
      return res.rows[0];
    },
    async listLinesByEntryIds(client, entryIds) {
      if (entryIds.length === 0) return [];
      const res = await client.query(
        `SELECT jl.id, jl.journal_entry_id, jl.account_id, jl.debit, jl.credit, jl.currency,
                fa.code AS account_code
         FROM journal_lines jl
         LEFT JOIN financial_accounts fa ON fa.id = jl.account_id
         WHERE jl.journal_entry_id = ANY($1::uuid[])
         ORDER BY jl.id ASC`,
        [entryIds],
      );
      return res.rows;
    },
    async listPostedLinesForReport(client, { periodId, currency }) {
      const conditions = ["je.status IN ('posted', 'reversed')"];
      const values = [];
      if (periodId) {
        values.push(periodId);
        conditions.push(`je.period_id = $${values.length}`);
      }
      if (currency) {
        values.push(currency);
        conditions.push(`jl.currency = $${values.length}`);
      }
      const res = await client.query(
        `SELECT jl.account_id, fa.code AS account_code, fa.name AS account_name,
                fa.account_type, jl.debit, jl.credit, jl.currency
         FROM journal_lines jl
         JOIN journal_entries je ON je.id = jl.journal_entry_id
         JOIN financial_accounts fa ON fa.id = jl.account_id
         WHERE ${conditions.join(' AND ')}`,
        values,
      );
      return res.rows;
    },

    // Expense categories & expenses
    async listExpenseCategories(client, limit) {
      const res = await client.query(
        `SELECT id, name, parent_id FROM expense_categories ORDER BY name ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findExpenseCategoryById(client, id) {
      const res = await client.query(
        `SELECT id, name, parent_id FROM expense_categories WHERE id = $1 LIMIT 1`,
        [id],
      );
      return res.rows[0] || null;
    },
    async createExpenseCategory(client, { name, parentId }) {
      const res = await client.query(
        `INSERT INTO expense_categories (name, parent_id) VALUES ($1, $2)
         RETURNING id, name, parent_id`,
        [name, parentId ?? null],
      );
      return res.rows[0];
    },
    async listExpenses(client, limit) {
      const res = await client.query(
        `SELECT e.id, e.category_id, ec.name AS category_name, e.supplier_id,
                e.journal_entry_id, e.amount, e.currency, e.status
         FROM expenses e
         LEFT JOIN expense_categories ec ON ec.id = e.category_id
         ORDER BY e.id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findExpenseByIdForUpdate(client, id) {
      const res = await client.query(
        `SELECT id, category_id, supplier_id, journal_entry_id, amount, currency, status
         FROM expenses WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return res.rows[0] || null;
    },
    async createExpense(client, { categoryId, supplierId, amount, currency }) {
      const res = await client.query(
        `INSERT INTO expenses (category_id, supplier_id, journal_entry_id, amount, currency, status)
         VALUES ($1, $2, NULL, $3, $4, 'pending')
         RETURNING id, category_id, supplier_id, journal_entry_id, amount, currency, status`,
        [categoryId, supplierId ?? null, amount, currency],
      );
      return res.rows[0];
    },
    async approveExpense(client, id) {
      const res = await client.query(
        `UPDATE expenses SET status = 'approved' WHERE id = $1 AND status = 'pending'
         RETURNING id, category_id, supplier_id, journal_entry_id, amount, currency, status`,
        [id],
      );
      return res.rows[0] || null;
    },

    // Budgets
    async listBudgets(client, limit) {
      const res = await client.query(
        `SELECT id, account_id, period_id, allocated_amount FROM budgets ORDER BY id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async upsertBudget(client, { accountId, periodId, allocatedAmount }) {
      const res = await client.query(
        `INSERT INTO budgets (account_id, period_id, allocated_amount)
         VALUES ($1, $2, $3)
         ON CONFLICT (account_id, period_id)
         DO UPDATE SET allocated_amount = EXCLUDED.allocated_amount
         RETURNING id, account_id, period_id, allocated_amount`,
        [accountId, periodId, allocatedAmount],
      );
      return res.rows[0];
    },

    // Bank accounts & transactions
    async listBankAccounts(client, limit) {
      const res = await client.query(
        `SELECT id, financial_account_id, bank_name, masked_number, currency
         FROM bank_accounts ORDER BY id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findBankAccountById(client, id) {
      const res = await client.query(
        `SELECT id, financial_account_id, bank_name, masked_number, currency
         FROM bank_accounts WHERE id = $1 LIMIT 1`,
        [id],
      );
      return res.rows[0] || null;
    },
    async createBankAccount(client, { financialAccountId, bankName, maskedNumber, currency }) {
      const res = await client.query(
        `INSERT INTO bank_accounts (financial_account_id, bank_name, masked_number, currency)
         VALUES ($1, $2, $3, $4)
         RETURNING id, financial_account_id, bank_name, masked_number, currency`,
        [financialAccountId, bankName, maskedNumber, currency],
      );
      return res.rows[0];
    },
    async listBankTransactions(client, limit) {
      const res = await client.query(
        `SELECT id, bank_account_id, external_reference, amount, booked_on
         FROM bank_transactions ORDER BY booked_on DESC, id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async insertBankTransactionIfNew(
      client,
      { bankAccountId, externalReference, amount, bookedOn },
    ) {
      if (externalReference) {
        const dup = await client.query(
          `SELECT id FROM bank_transactions
           WHERE bank_account_id = $1 AND external_reference = $2 LIMIT 1`,
          [bankAccountId, externalReference],
        );
        if (dup.rowCount > 0) return null;
      }
      const res = await client.query(
        `INSERT INTO bank_transactions (bank_account_id, external_reference, amount, booked_on)
         VALUES ($1, $2, $3, $4::date)
         RETURNING id, bank_account_id, external_reference, amount, booked_on`,
        [bankAccountId, externalReference ?? null, amount, bookedOn],
      );
      return res.rows[0];
    },

    // Taxes
    async listTaxRates(client, limit) {
      const res = await client.query(
        `SELECT id, name, percentage, jurisdiction, valid_from
         FROM tax_rates ORDER BY valid_from DESC, name ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async createTaxRate(client, { name, percentage, jurisdiction, validFrom }) {
      const res = await client.query(
        `INSERT INTO tax_rates (name, percentage, jurisdiction, valid_from)
         VALUES ($1, $2, $3, $4::date)
         RETURNING id, name, percentage, jurisdiction, valid_from`,
        [name, percentage, jurisdiction, validFrom],
      );
      return res.rows[0];
    },
    async listTaxRecords(client, limit) {
      const res = await client.query(
        `SELECT id, order_item_id, expense_id, tax_rate_id, journal_entry_id, amount
         FROM tax_records ORDER BY id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
  };
}

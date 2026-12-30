import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig } from '@axiom/config';
import { MIGRATIONS_DIR, deriveTenantSchemaName } from '@axiom/database';
import { signAccessToken } from '@axiom/security';
import { buildTestEnv, startTestServer } from '@axiom/testing';
import { buildContainer } from '../src/bootstrap/index.js';
import { createApp } from '../src/app.js';

function createLedgerMockPool() {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const schemaName = deriveTenantSchemaName('acme', tenantId);
  const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  const store = {
    accounts: new Map(),
    periods: new Map(),
    entries: new Map(),
    lines: [],
    expenseCats: new Map(),
    expenses: new Map(),
    budgets: new Map(),
    bankAccounts: new Map(),
    bankTx: [],
    taxRates: new Map(),
    taxRecords: [],
  };

  function makeClient() {
    let activeSchema = null;
    async function query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK') {
        if (s !== 'BEGIN') activeSchema = null;
        return { rows: [], rowCount: 0 };
      }
      if (s.startsWith('SET LOCAL search_path TO')) {
        activeSchema = s.match(/SET LOCAL search_path TO "([^"]+)"/)?.[1] || null;
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('FROM platform.tenants WHERE id = $1')) {
        return {
          rows:
            params[0] === tenantId
              ? [
                  {
                    id: tenantId,
                    slug: 'acme',
                    schema_name: schemaName,
                    business_name: 'Acme',
                    status: 'active',
                  },
                ]
              : [],
          rowCount: 1,
        };
      }
      if (s.includes('FROM platform.memberships m LEFT JOIN platform.roles r')) {
        return {
          rows:
            params[0] === tenantId && params[1] === userId
              ? [
                  {
                    id: randomUUID(),
                    tenant_id: tenantId,
                    user_id: userId,
                    role_id: null,
                    status: 'active',
                  },
                ]
              : [],
          rowCount: 1,
        };
      }
      if (activeSchema !== schemaName) throw new Error(`Missing tenant search_path for SQL: ${s}`);

      // accounts
      if (s.includes('FROM financial_accounts ORDER BY'))
        return { rows: [...store.accounts.values()], rowCount: store.accounts.size };
      if (s.includes('FROM financial_accounts WHERE upper(code) = upper($1)')) {
        const a = [...store.accounts.values()].find(
          (x) => x.code.toUpperCase() === String(params[0]).toUpperCase(),
        );
        return { rows: a ? [a] : [], rowCount: a ? 1 : 0 };
      }
      if (s.includes('FROM financial_accounts WHERE id = $1')) {
        const a = store.accounts.get(params[0]);
        return { rows: a ? [a] : [], rowCount: a ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO financial_accounts')) {
        const row = {
          id: randomUUID(),
          code: params[0],
          name: params[1],
          account_type: params[2],
          parent_id: params[3],
          is_active: params[4],
        };
        store.accounts.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('UPDATE financial_accounts SET')) {
        const a = store.accounts.get(params[0]);
        const mName = s.match(/name = \$(\d+)/);
        if (mName) a.name = params[Number(mName[1]) - 1];
        return { rows: [a], rowCount: 1 };
      }

      // periods
      if (s.includes('FROM accounting_periods ORDER BY'))
        return { rows: [...store.periods.values()], rowCount: store.periods.size };
      if (s.includes('FROM accounting_periods WHERE id = $1')) {
        const p = store.periods.get(params[0]);
        return { rows: p ? [{ ...p }] : [], rowCount: p ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO accounting_periods')) {
        const row = {
          id: randomUUID(),
          starts_on: params[0],
          ends_on: params[1],
          status: 'open',
          closed_at: null,
        };
        store.periods.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith("UPDATE accounting_periods SET status = 'closed'")) {
        const p = store.periods.get(params[0]);
        p.status = 'closed';
        p.closed_at = new Date().toISOString();
        return { rows: [{ ...p }], rowCount: 1 };
      }

      // journal entries & lines
      if (s.includes('FROM journal_entries ORDER BY'))
        return { rows: [...store.entries.values()], rowCount: store.entries.size };
      if (s.includes('FROM journal_entries WHERE period_id = $1')) {
        return {
          rows: [...store.entries.values()].filter((e) => e.period_id === params[0]),
          rowCount: 1,
        };
      }
      if (s.includes('FROM journal_entries WHERE id = $1')) {
        const e = store.entries.get(params[0]);
        return { rows: e ? [{ ...e }] : [], rowCount: e ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO journal_entries')) {
        const row = {
          id: randomUUID(),
          period_id: params[0],
          source_type: params[1],
          source_id: params[2],
          status: params[3],
          posted_at: params[4],
        };
        store.entries.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE journal_entries SET status = $2')) {
        const e = store.entries.get(params[0]);
        e.status = params[1];
        if (params[2]) e.posted_at = new Date().toISOString();
        return { rows: [{ ...e }], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO journal_lines')) {
        const row = {
          id: randomUUID(),
          journal_entry_id: params[0],
          account_id: params[1],
          debit: params[2],
          credit: params[3],
          currency: params[4],
        };
        store.lines.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes('FROM journal_lines jl LEFT JOIN financial_accounts fa')) {
        const ids = new Set(params[0]);
        const rows = store.lines
          .filter((l) => ids.has(l.journal_entry_id))
          .map((l) => ({ ...l, account_code: store.accounts.get(l.account_id)?.code }));
        return { rows, rowCount: rows.length };
      }
      if (s.includes("je.status IN ('posted', 'reversed')")) {
        const rows = store.lines
          .filter((l) => {
            const je = store.entries.get(l.journal_entry_id);
            return je && ['posted', 'reversed'].includes(je.status);
          })
          .map((l) => {
            const fa = store.accounts.get(l.account_id);
            return {
              ...l,
              account_code: fa.code,
              account_name: fa.name,
              account_type: fa.account_type,
            };
          });
        return { rows, rowCount: rows.length };
      }

      // expense categories & expenses
      if (s.includes('FROM expense_categories ORDER BY'))
        return { rows: [...store.expenseCats.values()], rowCount: store.expenseCats.size };
      if (s.includes('FROM expense_categories WHERE id = $1')) {
        const ec = store.expenseCats.get(params[0]);
        return { rows: ec ? [ec] : [], rowCount: ec ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO expense_categories')) {
        const row = { id: randomUUID(), name: params[0], parent_id: params[1] };
        store.expenseCats.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes('FROM expenses e LEFT JOIN expense_categories')) {
        return { rows: [...store.expenses.values()], rowCount: store.expenses.size };
      }
      if (s.includes('FROM expenses WHERE id = $1')) {
        const ex = store.expenses.get(params[0]);
        return { rows: ex ? [{ ...ex }] : [], rowCount: ex ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO expenses')) {
        const row = {
          id: randomUUID(),
          category_id: params[0],
          supplier_id: params[1],
          journal_entry_id: null,
          amount: params[2],
          currency: params[3],
          status: 'pending',
        };
        store.expenses.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith("UPDATE expenses SET status = 'approved'")) {
        const ex = store.expenses.get(params[0]);
        if (!ex || ex.status !== 'pending') return { rows: [], rowCount: 0 };
        ex.status = 'approved';
        return { rows: [{ ...ex }], rowCount: 1 };
      }

      // budgets
      if (s.includes('FROM budgets ORDER BY'))
        return { rows: [...store.budgets.values()], rowCount: store.budgets.size };
      if (s.includes('ON CONFLICT (account_id, period_id)')) {
        const key = `${params[0]}:${params[1]}`;
        const existing = store.budgets.get(key);
        const row = existing
          ? Object.assign(existing, { allocated_amount: params[2] })
          : {
              id: randomUUID(),
              account_id: params[0],
              period_id: params[1],
              allocated_amount: params[2],
            };
        store.budgets.set(key, row);
        return { rows: [row], rowCount: 1 };
      }

      // banks
      if (s.includes('FROM bank_accounts ORDER BY'))
        return { rows: [...store.bankAccounts.values()], rowCount: store.bankAccounts.size };
      if (s.includes('FROM bank_accounts WHERE id = $1')) {
        const ba = store.bankAccounts.get(params[0]);
        return { rows: ba ? [ba] : [], rowCount: ba ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO bank_accounts')) {
        const row = {
          id: randomUUID(),
          financial_account_id: params[0],
          bank_name: params[1],
          masked_number: params[2],
          currency: params[3],
        };
        store.bankAccounts.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes('FROM bank_transactions ORDER BY'))
        return { rows: store.bankTx, rowCount: store.bankTx.length };
      if (
        s.includes('FROM bank_transactions WHERE bank_account_id = $1 AND external_reference = $2')
      ) {
        const hit = store.bankTx.find(
          (t) => t.bank_account_id === params[0] && t.external_reference === params[1],
        );
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO bank_transactions')) {
        const row = {
          id: randomUUID(),
          bank_account_id: params[0],
          external_reference: params[1],
          amount: params[2],
          booked_on: params[3],
        };
        store.bankTx.push(row);
        return { rows: [row], rowCount: 1 };
      }

      // tax
      if (s.includes('FROM tax_rates ORDER BY'))
        return { rows: [...store.taxRates.values()], rowCount: store.taxRates.size };
      if (s.startsWith('INSERT INTO tax_rates')) {
        const row = {
          id: randomUUID(),
          name: params[0],
          percentage: params[1],
          jurisdiction: params[2],
          valid_from: params[3],
        };
        store.taxRates.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes('FROM tax_records ORDER BY'))
        return { rows: store.taxRecords, rowCount: store.taxRecords.length };

      throw new Error(`Unhandled SQL in ledger mock pool: ${s}`);
    }
    return { query, release() {} };
  }

  return {
    tenantId,
    userId,
    query: (sql, params) => makeClient().query(sql, params),
    connect: async () => makeClient(),
    end: async () => {},
  };
}

test('Phase 7 tenant migration SQL includes all 12 Module 05 tables and double-entry constraints', async () => {
  const sql = await readFile(join(MIGRATIONS_DIR, 'tenant', '0007_ledger.sql'), 'utf8');
  for (const tbl of [
    'financial_accounts',
    'accounting_periods',
    'journal_entries',
    'journal_lines',
    'expense_categories',
    'expenses',
    'budgets',
    'bank_accounts',
    'bank_transactions',
    'tax_rates',
    'tax_records',
    'account_balance_snapshots',
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`), `Missing ${tbl}`);
  }
  assert.ok(sql.includes('chk_journal_lines_single_side'));
});

test('Phase 7 Ledger — all 27 APIs (AX-090..AX-116), double-entry balance, immutability & reports', async () => {
  const pool = createLedgerMockPool();
  const config = loadConfig(buildTestEnv(), { loadDotenv: false });
  const container = buildContainer({ config, pool, cache: null, jobProducer: null });
  const srv = await startTestServer(createApp(container));

  const token = await signAccessToken({
    sub: pool.userId,
    email: 'cfo@acme.test',
    sid: randomUUID(),
    secret: config.JWT_ACCESS_SECRET,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
    ttlSeconds: 600,
  });

  async function req(method, path, body) {
    const res = await fetch(`${srv.baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        'x-tenant-id': pool.tenantId,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  }

  try {
    // AX-090..AX-092 Accounts
    const clearing = await req('POST', '/api/v1/financial-accounts', {
      code: 'CLR-1050',
      name: 'Gateway Clearing',
      account_type: 'asset',
    });
    const revenue = await req('POST', '/api/v1/financial-accounts', {
      code: 'SALES-4000',
      name: 'Product Sales',
      account_type: 'revenue',
    });
    assert.equal(clearing.status, 201);
    assert.equal(revenue.status, 201);
    assert.equal((await req('GET', '/api/v1/financial-accounts')).body.data.length, 2);
    assert.equal(
      (
        await req('PATCH', `/api/v1/financial-accounts/${clearing.body.data.id}`, {
          name: 'PG Clearing',
        })
      ).status,
      200,
    );

    // AX-093..AX-094 Periods
    const period = await req('POST', '/api/v1/accounting-periods', {
      starts_on: '2026-12-01',
      ends_on: '2026-12-31',
    });
    assert.equal(period.status, 201);
    const periodId = period.body.data.id;
    assert.equal((await req('GET', '/api/v1/accounting-periods')).body.data.length, 1);

    // AX-098 Reject unbalanced journal entry (5000 != 4900)
    const unbalanced = await req('POST', '/api/v1/journal-entries', {
      period_id: periodId,
      source_type: 'payment',
      lines: [
        { account_id: clearing.body.data.id, debit: '5000.00', credit: '0.00', currency: 'INR' },
        { account_id: revenue.body.data.id, debit: '0.00', credit: '4900.00', currency: 'INR' },
      ],
    });
    assert.equal(unbalanced.status, 422);
    assert.equal(unbalanced.body.error.code, 'JOURNAL_UNBALANCED');

    // Valid balanced draft
    const draft = await req('POST', '/api/v1/journal-entries', {
      period_id: periodId,
      source_type: 'payment',
      lines: [
        { account_id: clearing.body.data.id, debit: '5000.00', credit: '0.00', currency: 'INR' },
        { account_id: revenue.body.data.id, debit: '0.00', credit: '5000.00', currency: 'INR' },
      ],
    });
    assert.equal(draft.status, 201);
    const entryId = draft.body.data.id;

    // Cannot close period with draft entries remaining
    assert.equal((await req('POST', `/api/v1/accounting-periods/${periodId}/close`)).status, 409);

    // AX-099 Post balanced entry + double-post rejected
    const posted = await req('POST', `/api/v1/journal-entries/${entryId}/post`);
    assert.equal(posted.status, 200);
    assert.equal(posted.body.data.status, 'posted');
    assert.equal((await req('POST', `/api/v1/journal-entries/${entryId}/post`)).status, 409);

    // AX-096, AX-097
    assert.equal((await req('GET', '/api/v1/journal-entries')).body.data.length, 1);
    assert.equal((await req('GET', `/api/v1/journal-entries/${entryId}`)).status, 200);

    // AX-115 Account balances & AX-116 Profit & Loss (exact BigInt)
    const bals = await req('GET', '/api/v1/reports/account-balances');
    assert.equal(bals.status, 200);
    assert.equal(bals.body.data.length, 2);

    const pnl = await req('GET', '/api/v1/reports/profit-loss');
    assert.equal(pnl.status, 200);
    assert.equal(pnl.body.data[0].total_revenue, '5000.00');
    assert.equal(pnl.body.data[0].net_income, '5000.00');

    // AX-100 Reverse entry -> nets revenue back to 0.00 cleanly
    const rev = await req('POST', `/api/v1/journal-entries/${entryId}/reverse`, {});
    assert.equal(rev.status, 200);
    const pnlAfter = await req('GET', '/api/v1/reports/profit-loss');
    assert.equal(pnlAfter.body.data[0].net_income, '0.00');

    // AX-095 Close balanced period (now zero drafts!) -> closed period blocks new entries
    const close = await req('POST', `/api/v1/accounting-periods/${periodId}/close`);
    assert.equal(close.status, 201);
    assert.equal(close.body.data.status, 'closed');

    const postClosed = await req('POST', '/api/v1/journal-entries', {
      period_id: periodId,
      source_type: 'manual',
      lines: [
        { account_id: clearing.body.data.id, debit: '10.00', credit: '0.00', currency: 'INR' },
        { account_id: revenue.body.data.id, debit: '0.00', credit: '10.00', currency: 'INR' },
      ],
    });
    assert.equal(postClosed.status, 409);
    assert.equal(postClosed.body.error.code, 'PERIOD_CLOSED');

    // AX-104..AX-105 Expense categories & AX-101..AX-103 Expenses
    const expCat = await req('POST', '/api/v1/expense-categories', { name: 'Logistics' });
    assert.equal(expCat.status, 201);
    assert.equal((await req('GET', '/api/v1/expense-categories')).body.data.length, 1);

    const exp = await req('POST', '/api/v1/expenses', {
      category_id: expCat.body.data.id,
      amount: '1250.00',
      currency: 'INR',
    });
    assert.equal(exp.status, 201);
    assert.equal((await req('GET', '/api/v1/expenses')).body.data.length, 1);
    assert.equal((await req('POST', `/api/v1/expenses/${exp.body.data.id}/approve`)).status, 200);

    // AX-106..AX-107 Budgets
    const bud = await req('POST', '/api/v1/budgets', {
      account_id: revenue.body.data.id,
      period_id: periodId,
      allocated_amount: '50000.00',
    });
    assert.equal(bud.status, 201);
    assert.equal((await req('GET', '/api/v1/budgets')).body.data.length, 1);

    // AX-108..AX-111 Bank accounts & deduplicated statement import
    const bank = await req('POST', '/api/v1/bank-accounts', {
      financial_account_id: clearing.body.data.id,
      bank_name: 'HDFC Bank',
      masked_number: 'XXXX9013',
      currency: 'INR',
    });
    assert.equal(bank.status, 201);
    assert.equal((await req('GET', '/api/v1/bank-accounts')).body.data.length, 1);

    const imp = await req(
      'POST',
      `/api/v1/bank-accounts/${bank.body.data.id}/transactions/import`,
      {
        transactions: [
          { external_reference: 'UTR001', amount: '4900.00', booked_on: '2026-12-29' },
          { external_reference: 'UTR001', amount: '4900.00', booked_on: '2026-12-29' },
        ],
      },
    );
    assert.equal(imp.status, 201);
    assert.equal(imp.body.data.imported_count, 1);
    assert.equal(imp.body.data.skipped_duplicates, 1);
    assert.equal((await req('GET', '/api/v1/bank-transactions')).body.data.length, 1);

    // AX-112..AX-114 Tax rates & records
    const tr = await req('POST', '/api/v1/tax-rates', {
      name: 'GST 18%',
      percentage: '18.0000',
      jurisdiction: 'Gujarat',
      valid_from: '2026-04-01',
    });
    assert.equal(tr.status, 201);
    assert.equal((await req('GET', '/api/v1/tax-rates')).body.data.length, 1);
    assert.equal((await req('GET', '/api/v1/tax-records')).body.data.length, 0);
  } finally {
    await srv.close();
    await container.close();
  }
});

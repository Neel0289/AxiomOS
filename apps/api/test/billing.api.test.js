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

function createBillingMockPool() {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const schemaName = deriveTenantSchemaName('acme', tenantId);
  const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const customerId = randomUUID();
  const orderId = randomUUID();
  const cancelledOrderId = randomUUID();
  const variantId = randomUUID();
  const paymentId = randomUUID();
  const pendingPaymentId = randomUUID();
  const supplierId = randomUUID();
  const refundId = randomUUID();

  const store = {
    orders: new Map([
      [
        orderId,
        {
          id: orderId,
          customer_id: customerId,
          shipping_address_id: null,
          discount_id: null,
          status: 'confirmed',
          currency: 'INR',
          total_amount: '500.00',
          placed_at: new Date().toISOString(),
        },
      ],
      [
        cancelledOrderId,
        {
          id: cancelledOrderId,
          customer_id: customerId,
          shipping_address_id: null,
          discount_id: null,
          status: 'cancelled',
          currency: 'INR',
          total_amount: '100.00',
          placed_at: new Date().toISOString(),
        },
      ],
    ]),
    orderItems: [
      {
        id: randomUUID(),
        order_id: orderId,
        variant_id: variantId,
        quantity: 2,
        unit_price: '200.00',
        tax_amount: '50.00',
      },
    ],
    payments: new Map([
      [
        paymentId,
        {
          id: paymentId,
          payment_intent_id: randomUUID(),
          order_id: orderId,
          provider_payment_id: 'pay_mock_1',
          captured_amount: '500.00',
          status: 'captured',
        },
      ],
      [
        pendingPaymentId,
        {
          id: pendingPaymentId,
          payment_intent_id: randomUUID(),
          order_id: orderId,
          provider_payment_id: 'pay_mock_2',
          captured_amount: '100.00',
          status: 'authorized',
        },
      ],
    ]),
    refunds: new Map([[refundId, { id: refundId, payment_id: paymentId, amount: '50.00' }]]),
    suppliers: new Map([
      [
        supplierId,
        { id: supplierId, name: 'Acme Fabrics', email: 'ap@fabrics.test', status: 'active' },
      ],
    ]),
    invoices: new Map(),
    invoiceItems: [],
    invoicePayments: [],
    creditNotes: [],
    documents: new Map(),
    supplierBills: new Map(),
    supplierBillPayments: [],
    reconRuns: new Map(),
    reconMatches: [],
    reconExceptions: new Map(),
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
          rowCount: params[0] === tenantId ? 1 : 0,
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
          rowCount: params[0] === tenantId && params[1] === userId ? 1 : 0,
        };
      }
      if (activeSchema !== schemaName) {
        throw new Error(`Missing tenant search_path for SQL: ${s}`);
      }

      // Orders
      if (s.includes('FROM orders WHERE id = $1')) {
        const o = store.orders.get(params[0]);
        return { rows: o ? [{ ...o }] : [], rowCount: o ? 1 : 0 };
      }
      if (s.includes('FROM order_items WHERE order_id = ANY($1::uuid[])')) {
        const ids = new Set(params[0] || []);
        const rows = store.orderItems.filter((i) => ids.has(i.order_id));
        return { rows, rowCount: rows.length };
      }

      // Payments & Refunds
      if (s.includes('FROM payments WHERE id = $1')) {
        const p = store.payments.get(params[0]);
        return { rows: p ? [{ ...p }] : [], rowCount: p ? 1 : 0 };
      }
      if (s.includes('FROM refunds WHERE id = $1')) {
        const r = store.refunds.get(params[0]);
        return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
      }

      // Suppliers
      if (s.includes('FROM suppliers WHERE id = $1')) {
        const sup = store.suppliers.get(params[0]);
        return { rows: sup ? [{ ...sup }] : [], rowCount: sup ? 1 : 0 };
      }

      // Invoices
      if (s.includes('FROM invoices ORDER BY')) {
        const rows = [...store.invoices.values()].slice(0, params[0] || 50);
        return { rows, rowCount: rows.length };
      }
      if (s.includes("FROM invoices WHERE order_id = $1 AND status <> 'void'")) {
        const inv = [...store.invoices.values()].find(
          (x) => x.order_id === params[0] && x.status !== 'void',
        );
        return {
          rows: inv ? [{ id: inv.id, invoice_number: inv.invoice_number }] : [],
          rowCount: inv ? 1 : 0,
        };
      }
      if (s.includes('FROM invoices WHERE id = $1')) {
        const inv = store.invoices.get(params[0]);
        return { rows: inv ? [{ ...inv }] : [], rowCount: inv ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO invoices')) {
        const row = {
          id: randomUUID(),
          customer_id: params[0],
          order_id: params[1],
          invoice_number: params[2],
          status: 'issued',
          issued_at: new Date().toISOString(),
          due_at: params[3],
          total: params[4],
        };
        store.invoices.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE invoices SET status = $2')) {
        const inv = store.invoices.get(params[0]);
        if (!inv) return { rows: [], rowCount: 0 };
        inv.status = params[1];
        return { rows: [{ ...inv }], rowCount: 1 };
      }

      // Invoice items
      if (s.startsWith('INSERT INTO invoice_items')) {
        const row = {
          id: randomUUID(),
          invoice_id: params[0],
          order_item_id: params[1],
          description: params[2],
          quantity: params[3],
          amount: params[4],
        };
        store.invoiceItems.push(row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.includes('FROM invoice_items WHERE invoice_id = ANY($1::uuid[])')) {
        const ids = new Set(params[0] || []);
        const rows = store.invoiceItems.filter((i) => ids.has(i.invoice_id));
        return { rows, rowCount: rows.length };
      }

      // Invoice payments
      if (s.includes('FROM invoice_payments WHERE invoice_id = $1')) {
        const rows = store.invoicePayments.filter((p) => p.invoice_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (
        s.includes('SUM(amount), 0)::text AS total FROM invoice_payments WHERE payment_id = $1')
      ) {
        const sum = store.invoicePayments
          .filter((p) => p.payment_id === params[0])
          .reduce((acc, p) => acc + Math.round(Number(p.amount) * 100), 0);
        return { rows: [{ total: (sum / 100).toFixed(2) }], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO invoice_payments')) {
        const row = {
          id: randomUUID(),
          invoice_id: params[0],
          payment_id: params[1],
          amount: params[2],
        };
        store.invoicePayments.push(row);
        return { rows: [{ ...row }], rowCount: 1 };
      }

      // Credit notes
      if (s.includes("FROM credit_notes WHERE invoice_id = $1 AND status <> 'void'")) {
        const rows = store.creditNotes.filter(
          (c) => c.invoice_id === params[0] && c.status !== 'void',
        );
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('INSERT INTO credit_notes')) {
        const row = {
          id: randomUUID(),
          invoice_id: params[0],
          refund_id: params[1],
          amount: params[2],
          status: 'issued',
        };
        store.creditNotes.push(row);
        return { rows: [{ ...row }], rowCount: 1 };
      }

      // Financial documents
      if (s.includes('FROM financial_documents WHERE invoice_id = $1')) {
        const d = store.documents.get(params[0]);
        return { rows: d ? [{ ...d }] : [], rowCount: d ? 1 : 0 };
      }

      // Supplier bills
      if (s.includes('FROM supplier_bills ORDER BY')) {
        const rows = [...store.supplierBills.values()].slice(0, params[0] || 50);
        return { rows, rowCount: rows.length };
      }
      if (s.includes('FROM supplier_bills WHERE id = $1')) {
        const b = store.supplierBills.get(params[0]);
        return { rows: b ? [{ ...b }] : [], rowCount: b ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO supplier_bills')) {
        const row = {
          id: randomUUID(),
          supplier_id: params[0],
          purchase_order_id: params[1],
          bill_number: params[2],
          due_at: params[3],
          amount: params[4],
          status: 'open',
        };
        store.supplierBills.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE supplier_bills SET status = $2')) {
        const b = store.supplierBills.get(params[0]);
        if (!b) return { rows: [], rowCount: 0 };
        b.status = params[1];
        return { rows: [{ ...b }], rowCount: 1 };
      }
      if (s.includes('FROM supplier_bill_payments WHERE supplier_bill_id = $1')) {
        const rows = store.supplierBillPayments.filter((p) => p.supplier_bill_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('INSERT INTO supplier_bill_payments')) {
        const row = {
          id: randomUUID(),
          supplier_bill_id: params[0],
          bank_transaction_id: params[1],
          amount: params[2],
          paid_at: new Date().toISOString(),
        };
        store.supplierBillPayments.push(row);
        return { rows: [{ ...row }], rowCount: 1 };
      }

      // Reconciliation
      if (s.startsWith('INSERT INTO reconciliation_runs')) {
        const row = {
          id: randomUUID(),
          started_at: new Date().toISOString(),
          finished_at: null,
          source: params[0],
          status: 'queued',
        };
        store.reconRuns.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.includes('FROM reconciliation_runs ORDER BY')) {
        const rows = [...store.reconRuns.values()].slice(0, params[0] || 50);
        return { rows, rowCount: rows.length };
      }
      if (s.includes('FROM reconciliation_runs WHERE id = $1')) {
        const r = store.reconRuns.get(params[0]);
        return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
      }
      if (s.includes('FROM reconciliation_matches WHERE run_id = $1')) {
        const rows = store.reconMatches.filter((m) => m.run_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (s.includes('FROM reconciliation_exceptions WHERE id = $1')) {
        const ex = store.reconExceptions.get(params[0]);
        return { rows: ex ? [{ ...ex }] : [], rowCount: ex ? 1 : 0 };
      }
      if (s.includes('FROM reconciliation_exceptions')) {
        let rows = [...store.reconExceptions.values()];
        if (s.includes('run_id = $1')) rows = rows.filter((x) => x.run_id === params[0]);
        else if (s.includes('status = $1')) rows = rows.filter((x) => x.status === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('UPDATE reconciliation_exceptions SET status = $2')) {
        const ex = store.reconExceptions.get(params[0]);
        if (!ex) return { rows: [], rowCount: 0 };
        ex.status = params[1];
        return { rows: [{ ...ex }], rowCount: 1 };
      }

      throw new Error(`Unhandled SQL in billing mock pool: ${s}`);
    }

    return { query, release() {} };
  }

  return {
    tenantId,
    userId,
    orderId,
    cancelledOrderId,
    paymentId,
    pendingPaymentId,
    supplierId,
    refundId,
    store,
    query: (sql, params) => makeClient().query(sql, params),
    connect: async () => makeClient(),
    end: async () => {},
  };
}

test('0008_billing.sql defines all 10 Module 06 tables and key integrity constraints', async () => {
  const sql = await readFile(join(MIGRATIONS_DIR, 'tenant', '0008_billing.sql'), 'utf8');
  for (const tbl of [
    'invoices',
    'invoice_items',
    'invoice_payments',
    'supplier_bills',
    'supplier_bill_payments',
    'credit_notes',
    'reconciliation_runs',
    'reconciliation_matches',
    'reconciliation_exceptions',
    'financial_documents',
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${tbl}\\b`), `Missing table ${tbl}`);
  }
  assert.match(sql, /ON DELETE RESTRICT/);
  assert.match(sql, /refund_id UUID REFERENCES refunds\(id\)/);
  assert.match(sql, /chk_financial_documents_sha256/);
});

test('Phase 8 Billing APIs (AX-117..AX-131): invoices, allocations, credit notes, bills & reconciliation', async () => {
  const env = buildTestEnv();
  const config = loadConfig(env, { loadDotenv: false });
  const pool = createBillingMockPool();
  const auditEvents = [];
  const container = buildContainer({
    config,
    pool,
    cache: null,
    jobProducer: null,
    auditRecorder: { record: (e) => auditEvents.push(e) },
  });
  const app = createApp(container);
  const server = await startTestServer(app);

  let token;
  let headers;
  async function req(method, path, body, customHeaders = headers) {
    const res = await fetch(`${server.baseUrl}${path}`, {
      method,
      headers: customHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, body: json };
  }

  try {
    token = await signAccessToken({
      sub: pool.userId,
      email: 'billing@acme.test',
      sid: randomUUID(),
      secret: config.JWT_ACCESS_SECRET,
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      ttlSeconds: 600,
    });
    headers = {
      Authorization: `Bearer ${token}`,
      'X-Tenant-Id': pool.tenantId,
      'Content-Type': 'application/json',
    };
    // Unauthorized without token
    const unauth = await req('GET', '/api/v1/invoices', undefined, {
      'X-Tenant-Id': pool.tenantId,
    });
    assert.equal(unauth.status, 401);

    // Reject _documentation_pending via strict Zod validation
    const badSchema = await req('POST', `/api/v1/orders/${pool.orderId}/invoices`, {
      _documentation_pending: true,
    });
    assert.equal(badSchema.status, 400);

    // AX-117: Cancelled order cannot be invoiced
    const cancelInv = await req('POST', `/api/v1/orders/${pool.cancelledOrderId}/invoices`, {});
    assert.equal(cancelInv.status, 409);

    // AX-117: Issue invoice from authoritative order
    const issued = await req('POST', `/api/v1/orders/${pool.orderId}/invoices`, {
      invoice_number: 'INV-2026-0001',
    });
    assert.equal(issued.status, 201);
    const invoiceId = issued.body.data.id;
    assert.equal(issued.body.data.total, '500.00');
    assert.equal(issued.body.data.status, 'issued');
    assert.equal(issued.body.data.items.length, 1);
    assert.equal(issued.body.data.items[0].amount, '450.00');

    // Duplicate invoice prevented
    const dupInv = await req('POST', `/api/v1/orders/${pool.orderId}/invoices`, {});
    assert.equal(dupInv.status, 409);

    // AX-118: List invoices
    const listInv = await req('GET', '/api/v1/invoices');
    assert.equal(listInv.status, 200);
    assert.equal(listInv.body.data.length, 1);

    // AX-120: Document metadata pending before PDF generation, then available when stored
    const docPending = await req('GET', `/api/v1/invoices/${invoiceId}/document`);
    assert.equal(docPending.status, 200);
    assert.equal(docPending.body.data.status, 'pending_generation');
    pool.store.documents.set(invoiceId, {
      id: randomUUID(),
      invoice_id: invoiceId,
      supplier_bill_id: null,
      expense_id: null,
      storage_key: `tenants/${pool.tenantId}/invoices/${invoiceId}.pdf`,
      mime_type: 'application/pdf',
      sha256: 'a'.repeat(64),
    });
    const docAvail = await req('GET', `/api/v1/invoices/${invoiceId}/document`);
    assert.equal(docAvail.status, 200);
    assert.equal(docAvail.body.data.status, 'available');

    // AX-121: Reject non-captured payment allocation
    const badPay = await req('POST', `/api/v1/invoices/${invoiceId}/payments`, {
      payment_id: pool.pendingPaymentId,
      amount: '100.00',
    });
    assert.equal(badPay.status, 422);

    // AX-121: Reject over-allocation
    const overAlloc = await req('POST', `/api/v1/invoices/${invoiceId}/payments`, {
      payment_id: pool.paymentId,
      amount: '500.01',
    });
    assert.equal(overAlloc.status, 422);
    assert.equal(overAlloc.body.error.code, 'ALLOCATION_EXCEEDS_BALANCE');

    // AX-121: Partial allocation transitions invoice to partially_paid
    const alloc1 = await req('POST', `/api/v1/invoices/${invoiceId}/payments`, {
      payment_id: pool.paymentId,
      amount: '300.00',
    });
    assert.equal(alloc1.status, 201);

    // AX-119: Read invoice shows partial allocation & status
    const getInv1 = await req('GET', `/api/v1/invoices/${invoiceId}`);
    assert.equal(getInv1.status, 200);
    assert.equal(getInv1.body.data.status, 'partially_paid');
    assert.equal(getInv1.body.data.payments.length, 1);

    // AX-121: Remaining 200.00 settles invoice to paid
    const alloc2 = await req('POST', `/api/v1/invoices/${invoiceId}/payments`, {
      payment_id: pool.paymentId,
      amount: '200.00',
    });
    assert.equal(alloc2.status, 201);
    const getInvPaid = await req('GET', `/api/v1/invoices/${invoiceId}`);
    assert.equal(getInvPaid.body.data.status, 'paid');

    // AX-122: Issue standalone credit note WITHOUT refund_id
    const cn1 = await req('POST', `/api/v1/invoices/${invoiceId}/credit-notes`, {
      amount: '150.00',
    });
    assert.equal(cn1.status, 201);
    assert.equal(cn1.body.data.refund_id, null);

    // AX-122: Reject credit note exceeding remaining creditable balance (500 - 150 = 350)
    const cnOver = await req('POST', `/api/v1/invoices/${invoiceId}/credit-notes`, {
      amount: '350.01',
    });
    assert.equal(cnOver.status, 422);
    assert.equal(cnOver.body.error.code, 'CREDIT_LIMIT_EXCEEDED');

    // AX-122: Credit note linked to refund reaching full invoice total marks invoice credited
    const cn2 = await req('POST', `/api/v1/invoices/${invoiceId}/credit-notes`, {
      amount: '350.00',
      refund_id: pool.refundId,
    });
    assert.equal(cn2.status, 201);
    assert.equal(cn2.body.data.refund_id, pool.refundId);
    const getInvCredited = await req('GET', `/api/v1/invoices/${invoiceId}`);
    assert.equal(getInvCredited.body.data.status, 'credited');

    // AX-124: Create supplier bill (unknown supplier rejected)
    const badSup = await req('POST', '/api/v1/supplier-bills', {
      supplier_id: randomUUID(),
      bill_number: 'BILL-ERR',
      due_at: '2026-12-31',
      amount: '250.00',
    });
    assert.equal(badSup.status, 422);

    const billRes = await req('POST', '/api/v1/supplier-bills', {
      supplier_id: pool.supplierId,
      bill_number: 'BILL-2026-01',
      due_at: '2026-12-31',
      amount: '250.00',
    });
    assert.equal(billRes.status, 201);
    const billId = billRes.body.data.id;
    assert.equal(billRes.body.data.status, 'open');

    // AX-123: List supplier bills
    const listBills = await req('GET', '/api/v1/supplier-bills');
    assert.equal(listBills.status, 200);
    assert.equal(listBills.body.data.length, 1);

    // AX-126: Reject supplier bill overpayment
    const overPayBill = await req('POST', `/api/v1/supplier-bills/${billId}/payments`, {
      amount: '250.01',
    });
    assert.equal(overPayBill.status, 422);
    assert.equal(overPayBill.body.error.code, 'ALLOCATION_EXCEEDS_BALANCE');

    // AX-126: Partial + final payment transitions open -> partially_paid -> paid
    const bp1 = await req('POST', `/api/v1/supplier-bills/${billId}/payments`, {
      amount: '100.00',
    });
    assert.equal(bp1.status, 201);
    const getBill1 = await req('GET', `/api/v1/supplier-bills/${billId}`);
    assert.equal(getBill1.status, 200);
    assert.equal(getBill1.body.data.status, 'partially_paid');
    const bp2 = await req('POST', `/api/v1/supplier-bills/${billId}/payments`, {
      amount: '150.00',
    });
    assert.equal(bp2.status, 201);
    const getBill2 = await req('GET', `/api/v1/supplier-bills/${billId}`);
    assert.equal(getBill2.body.data.status, 'paid');

    // AX-127: Request reconciliation run (202 Accepted)
    const runRes = await req('POST', '/api/v1/reconciliation-runs', {
      source: 'bank_settlement_exact_ref',
    });
    assert.equal(runRes.status, 202);
    const runId = runRes.body.data.id;
    assert.equal(runRes.body.data.status, 'queued');

    // Seed an exception for this run
    const exId = randomUUID();
    pool.store.reconExceptions.set(exId, {
      id: exId,
      run_id: runId,
      payment_id: pool.paymentId,
      bank_transaction_id: null,
      reason: 'Missing matching bank deposit reference',
      status: 'open',
    });

    // AX-128 & AX-129: List & get reconciliation run
    const listRuns = await req('GET', '/api/v1/reconciliation-runs');
    assert.equal(listRuns.status, 200);
    assert.equal(listRuns.body.data.length, 1);
    const getRun = await req('GET', `/api/v1/reconciliation-runs/${runId}`);
    assert.equal(getRun.status, 200);
    assert.equal(getRun.body.data.exceptions.length, 1);

    // AX-130: List open exceptions
    const listEx = await req('GET', '/api/v1/reconciliation-exceptions');
    assert.equal(listEx.status, 200);
    assert.equal(listEx.body.data.length, 1);

    // AX-131: Resolve exception & block double resolution
    const resolved = await req('POST', `/api/v1/reconciliation-exceptions/${exId}/resolve`, {
      status: 'resolved',
      resolution_note: 'Verified bank credit on next-day statement',
    });
    assert.equal(resolved.status, 200);
    assert.equal(resolved.body.data.status, 'resolved');

    const doubleResolve = await req('POST', `/api/v1/reconciliation-exceptions/${exId}/resolve`, {
      status: 'ignored',
    });
    assert.equal(doubleResolve.status, 409);

    assert.ok(auditEvents.some((e) => e.action === 'invoice.issued'));
    assert.ok(auditEvents.some((e) => e.action === 'invoice_payment.allocated'));
    assert.ok(auditEvents.some((e) => e.action === 'credit_note.issued'));
    assert.ok(auditEvents.some((e) => e.action === 'reconciliation_run.requested'));
    assert.ok(auditEvents.some((e) => e.action === 'reconciliation_exception.resolved'));
  } finally {
    await server.close();
  }
});

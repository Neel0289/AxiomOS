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
import { signWebhookPayload } from '../src/modules/payments/payment-provider.adapter.js';

function createPaymentsMockPool() {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const schemaName = deriveTenantSchemaName('acme', tenantId);
  const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const orderId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const settlementId = '77777777-7777-4777-8777-777777777777';

  const store = {
    orders: new Map([
      [orderId, { id: orderId, status: 'pending', total_amount: '5000.00', currency: 'INR' }],
    ]),
    idempotency: new Map(),
    intents: new Map(),
    attempts: [],
    payments: new Map(),
    refunds: new Map(),
    webhooks: new Map(),
    disputes: new Map(),
    settlements: new Map([
      [
        settlementId,
        {
          id: settlementId,
          gateway: 'sandbox',
          provider_settlement_id: 'settle_sbx_001',
          net_amount: '4900.00',
          currency: 'INR',
          settled_at: '2026-12-30T10:00:00Z',
        },
      ],
    ]),
    settlementItems: [
      {
        id: randomUUID(),
        settlement_id: settlementId,
        payment_id: null,
        refund_id: null,
        gross_amount: '5000.00',
        fee_amount: '100.00',
        net_amount: '4900.00',
      },
    ],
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
      if (s.includes("to_regclass(format('%I.outbox_events'")) {
        return { rows: [{ tbl: null }], rowCount: 1 };
      }

      // idempotency
      if (s.includes('FROM idempotency_records WHERE operation = $1 AND idempotency_key = $2')) {
        const hit = [...store.idempotency.values()].find(
          (i) => i.operation === params[0] && i.idempotency_key === params[1],
        );
        return { rows: hit ? [{ ...hit }] : [], rowCount: hit ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO idempotency_records')) {
        const row = {
          id: randomUUID(),
          operation: params[0],
          idempotency_key: params[1],
          request_hash: params[2],
          status: 'in_progress',
          response_ref: null,
          expires_at: params[3],
        };
        store.idempotency.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith("UPDATE idempotency_records SET status = 'completed'")) {
        const row = store.idempotency.get(params[0]);
        row.status = 'completed';
        row.response_ref = params[1];
        return { rows: [], rowCount: 1 };
      }

      // orders
      if (s.includes('FROM orders WHERE id = $1')) {
        const o = store.orders.get(params[0]);
        return { rows: o ? [{ ...o }] : [], rowCount: o ? 1 : 0 };
      }

      // payment_intents & attempts
      if (s.startsWith('INSERT INTO payment_intents')) {
        const row = {
          id: randomUUID(),
          order_id: params[0],
          amount: params[1],
          currency: params[2],
          status: params[3],
          gateway: params[4],
          provider_intent_id: params[5],
        };
        store.intents.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.includes('FROM payment_intents WHERE id = $1')) {
        const i = store.intents.get(params[0]);
        return { rows: i ? [{ ...i }] : [], rowCount: i ? 1 : 0 };
      }
      if (s.includes('FROM payment_intents WHERE provider_intent_id = $1')) {
        const i = [...store.intents.values()].find((x) => x.provider_intent_id === params[0]);
        return { rows: i ? [{ ...i }] : [], rowCount: i ? 1 : 0 };
      }
      if (s.startsWith('UPDATE payment_intents SET status = $2')) {
        const i = store.intents.get(params[0]);
        i.status = params[1];
        return { rows: [{ ...i }], rowCount: 1 };
      }
      if (s.includes('FROM payment_attempts WHERE payment_intent_id = $1')) {
        return {
          rows: store.attempts.filter((a) => a.payment_intent_id === params[0]),
          rowCount: 1,
        };
      }
      if (s.startsWith('INSERT INTO payment_attempts')) {
        const row = {
          id: randomUUID(),
          payment_intent_id: params[0],
          provider_payment_id: params[1],
          status: params[2],
          failure_code: params[3],
          attempted_at: new Date().toISOString(),
        };
        store.attempts.push(row);
        return { rows: [row], rowCount: 1 };
      }

      // payments
      if (s.includes('FROM payments ORDER BY')) {
        return { rows: [...store.payments.values()], rowCount: store.payments.size };
      }
      if (s.includes('FROM payments WHERE payment_intent_id = $1')) {
        return {
          rows: [...store.payments.values()].filter((p) => p.payment_intent_id === params[0]),
          rowCount: 1,
        };
      }
      if (s.includes('FROM payments WHERE id = $1')) {
        const p = store.payments.get(params[0]);
        return { rows: p ? [{ ...p }] : [], rowCount: p ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO payments')) {
        const row = {
          id: randomUUID(),
          payment_intent_id: params[0],
          order_id: params[1],
          provider_payment_id: params[2],
          captured_amount: params[3],
          status: params[4],
        };
        store.payments.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE payments SET status = $2')) {
        const p = store.payments.get(params[0]);
        p.status = params[1];
        return { rows: [{ ...p }], rowCount: 1 };
      }

      // refunds
      if (s.includes('FROM refunds WHERE id = $1')) {
        const r = store.refunds.get(params[0]);
        return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
      }
      if (s.includes("FROM refunds WHERE payment_id = $1 AND status <> 'failed'")) {
        const rows = [...store.refunds.values()].filter(
          (r) => r.payment_id === params[0] && r.status !== 'failed',
        );
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('INSERT INTO refunds')) {
        const row = {
          id: randomUUID(),
          payment_id: params[0],
          return_id: params[1],
          amount: params[2],
          status: params[3],
          provider_refund_id: params[4],
          idempotency_key_id: params[5],
        };
        store.refunds.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }

      // webhooks
      if (s.includes('FROM payment_webhook_events WHERE provider_event_id = $1')) {
        const w = store.webhooks.get(params[0]);
        return { rows: w ? [w] : [], rowCount: w ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO payment_webhook_events')) {
        const row = {
          id: randomUUID(),
          provider_event_id: params[2],
          processed_at: new Date().toISOString(),
        };
        store.webhooks.set(params[2], row);
        return { rows: [row], rowCount: 1 };
      }

      // disputes & settlements
      if (s.includes('FROM payment_disputes WHERE payment_id = $1')) {
        return {
          rows: [...store.disputes.values()].filter((d) => d.payment_id === params[0]),
          rowCount: 0,
        };
      }
      if (s.includes('FROM settlements ORDER BY')) {
        return { rows: [...store.settlements.values()], rowCount: store.settlements.size };
      }
      if (s.includes('FROM settlements WHERE id = $1')) {
        const st = store.settlements.get(params[0]);
        return { rows: st ? [st] : [], rowCount: st ? 1 : 0 };
      }
      if (s.includes('FROM settlement_items WHERE settlement_id = $1')) {
        return {
          rows: store.settlementItems.filter((si) => si.settlement_id === params[0]),
          rowCount: 1,
        };
      }

      throw new Error(`Unhandled SQL in payments mock pool: ${s}`);
    }
    return { query, release() {} };
  }

  return {
    tenantId,
    userId,
    orderId,
    settlementId,
    store,
    query: (sql, params) => makeClient().query(sql, params),
    connect: async () => makeClient(),
    end: async () => {},
  };
}

test('Phase 6 tenant migration SQL includes all 9 Module 04 tables', async () => {
  const sql = await readFile(join(MIGRATIONS_DIR, 'tenant', '0006_payments.sql'), 'utf8');
  for (const tbl of [
    'payment_intents',
    'payment_attempts',
    'payments',
    'refunds',
    'payment_webhook_events',
    'payment_disputes',
    'settlements',
    'settlement_items',
    'idempotency_records',
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`), `Missing ${tbl}`);
  }
  assert.ok(sql.includes('uq_idempotency_op_key'));
});

test('Phase 6 Payments — all 10 APIs (AX-080..AX-089), idempotency, raw webhook HMAC & refund guards', async () => {
  const webhookSecret = 'test-webhook-secret-0123456789abcdef';
  const pool = createPaymentsMockPool();
  const config = loadConfig(
    buildTestEnv({ PAYMENT_PROVIDER: 'sandbox', PAYMENT_WEBHOOK_SECRET: webhookSecret }),
    { loadDotenv: false },
  );
  const container = buildContainer({ config, pool, cache: null, jobProducer: null });
  const srv = await startTestServer(createApp(container));

  const token = await signAccessToken({
    sub: pool.userId,
    email: 'pay@acme.test',
    sid: randomUUID(),
    secret: config.JWT_ACCESS_SECRET,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
    ttlSeconds: 600,
  });

  async function req(method, path, { body, headers: extra = {}, auth = true } = {}) {
    const headers = { 'content-type': 'application/json', 'x-tenant-id': pool.tenantId, ...extra };
    if (auth) headers.authorization = `Bearer ${token}`;
    const res = await fetch(`${srv.baseUrl}${path}`, {
      method,
      headers,
      body:
        body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    });
    return { status: res.status, body: await res.json() };
  }

  try {
    // Reject missing Idempotency-Key
    const noKey = await req('POST', `/api/v1/orders/${pool.orderId}/payment-intents`, { body: {} });
    assert.equal(noKey.status, 422);

    // Reject client-supplied final amount
    const clientAmount = await req('POST', `/api/v1/orders/${pool.orderId}/payment-intents`, {
      body: { amount: '1.00' },
      headers: { 'idempotency-key': 'ik-bad-amt' },
    });
    assert.equal(clientAmount.status, 400);

    // AX-080 Create intent (uses authoritative 5000.00 INR from orders)
    const pi = await req('POST', `/api/v1/orders/${pool.orderId}/payment-intents`, {
      body: { gateway: 'sandbox' },
      headers: { 'idempotency-key': 'ik-intent-1' },
    });
    assert.equal(pi.status, 201);
    assert.equal(pi.body.data.amount, '5000.00');
    const intentId = pi.body.data.id;
    const providerIntentId = pi.body.data.provider_intent_id;

    // Replay same Idempotency-Key returns same intent without duplicate creation
    const piReplay = await req('POST', `/api/v1/orders/${pool.orderId}/payment-intents`, {
      body: { gateway: 'sandbox' },
      headers: { 'idempotency-key': 'ik-intent-1' },
    });
    assert.equal(piReplay.status, 201);
    assert.equal(piReplay.body.data.id, intentId);
    assert.equal(pool.store.intents.size, 1);

    // Conflicting payload with same key -> 409 IDEMPOTENCY_CONFLICT
    const piConflict = await req('POST', `/api/v1/orders/${pool.orderId}/payment-intents`, {
      body: { gateway: 'stripe' },
      headers: { 'idempotency-key': 'ik-intent-1' },
    });
    assert.equal(piConflict.status, 409);
    assert.equal(piConflict.body.error.code, 'IDEMPOTENCY_CONFLICT');

    // AX-085 Webhook rejects invalid signature
    const rawPayload = JSON.stringify({
      event_id: 'evt_sbx_001',
      event_type: 'payment.succeeded',
      data: {
        provider_intent_id: providerIntentId,
        provider_payment_id: 'pay_sbx_001',
        amount: '5000.00',
      },
    });
    const badSig = await req('POST', '/api/v1/webhooks/payments/sandbox', {
      auth: false,
      body: rawPayload,
      headers: { 'x-webhook-signature': 'deadbeef' },
    });
    assert.equal(badSig.status, 401);

    // Valid signed webhook captures payment
    const sig = signWebhookPayload(rawPayload, webhookSecret);
    const whOk = await req('POST', '/api/v1/webhooks/payments/sandbox', {
      auth: false,
      body: rawPayload,
      headers: { 'x-webhook-signature': sig },
    });
    assert.equal(whOk.status, 200);
    assert.equal(whOk.body.data.duplicate, false);
    const paymentId = whOk.body.data.payment_id;
    assert.ok(paymentId);

    // Replay same webhook event -> deduplicated (no duplicate payment!)
    const whDup = await req('POST', '/api/v1/webhooks/payments/sandbox', {
      auth: false,
      body: rawPayload,
      headers: { 'x-webhook-signature': sig },
    });
    assert.equal(whDup.status, 200);
    assert.equal(whDup.body.data.duplicate, true);
    assert.equal(pool.store.payments.size, 1);

    // AX-081, AX-089, AX-082
    assert.equal(
      (await req('GET', `/api/v1/payment-intents/${intentId}`)).body.data.status,
      'succeeded',
    );
    assert.equal((await req('GET', '/api/v1/payments')).body.data.length, 1);
    assert.equal(
      (await req('GET', `/api/v1/payments/${paymentId}`)).body.data.captured_amount,
      '5000.00',
    );

    // AX-083 Partial refund (2000.00) + idempotent replay + over-refund guard (3500.00 > 3000.00 remaining!)
    const r1 = await req('POST', `/api/v1/payments/${paymentId}/refunds`, {
      body: { amount: '2000.00' },
      headers: { 'idempotency-key': 'ik-rfnd-1' },
    });
    assert.equal(r1.status, 201);
    const refundId = r1.body.data.id;

    const r1Replay = await req('POST', `/api/v1/payments/${paymentId}/refunds`, {
      body: { amount: '2000.00' },
      headers: { 'idempotency-key': 'ik-rfnd-1' },
    });
    assert.equal(r1Replay.body.data.id, refundId);
    assert.equal(pool.store.refunds.size, 1);

    const overRefund = await req('POST', `/api/v1/payments/${paymentId}/refunds`, {
      body: { amount: '3500.00' },
      headers: { 'idempotency-key': 'ik-rfnd-over' },
    });
    assert.equal(overRefund.status, 422);
    assert.equal(overRefund.body.error.code, 'REFUND_LIMIT_EXCEEDED');

    // AX-084 Refund status & AX-086 Disputes & AX-087/088 Settlements
    assert.equal((await req('GET', `/api/v1/refunds/${refundId}`)).body.data.amount, '2000.00');
    assert.equal((await req('GET', `/api/v1/payments/${paymentId}/disputes`)).body.data.length, 0);
    assert.equal((await req('GET', '/api/v1/settlements')).body.data.length, 1);
    assert.equal(
      (await req('GET', `/api/v1/settlements/${pool.settlementId}`)).body.data.items.length,
      1,
    );
  } finally {
    await srv.close();
    await container.close();
  }
});

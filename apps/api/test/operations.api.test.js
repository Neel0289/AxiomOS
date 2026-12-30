import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig } from '@axiom/config';
import { MIGRATIONS_DIR, deriveTenantSchemaName } from '@axiom/database';
import { JobNames } from '@axiom/messaging';
import { signAccessToken } from '@axiom/security';
import { buildTestEnv, startTestServer } from '@axiom/testing';
import { buildContainer } from '../src/bootstrap/index.js';
import { createApp } from '../src/app.js';
import { assertSafeWebhookUrl, signOutboundWebhook } from '../src/modules/operations/ssrf-guard.js';
import {
  createOperationsProcessor,
  processWithInboxDedupe,
} from '../../worker/src/processors/operations.processor.js';

function createOperationsMockPool() {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const schemaName = deriveTenantSchemaName('acme', tenantId);
  const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  const store = {
    approvals: new Map(),
    decisions: [],
    auditLogs: [],
    notifications: [
      {
        id: randomUUID(),
        user_id: userA,
        channel: 'in_app',
        event_type: 'order.created',
        title: 'New order received',
        body: 'Order placed',
        status: 'sent',
        read_at: null,
        created_at: new Date().toISOString(),
      },
    ],
    prefs: new Map(),
    webhooks: new Map(),
    deliveries: [],
    uploads: new Map(),
    integrations: new Map(),
    riskAlerts: new Map([
      [
        '99999999-9999-4999-8999-999999999999',
        {
          id: '99999999-9999-4999-8999-999999999999',
          rule_code: 'HIGH_REFUND_VELOCITY',
          severity: 'high',
          resource_type: 'payment',
          resource_id: randomUUID(),
          summary: 'Spike in refund velocity detected',
          status: 'open',
          resolution_note: null,
          resolved_by: null,
          resolved_at: null,
          created_at: new Date().toISOString(),
        },
      ],
    ]),
    outbox: [],
    inbox: new Set(),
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
      if (s.includes("FROM platform.tenants WHERE status = 'active'")) {
        return { rows: [{ id: tenantId, schema_name: schemaName }], rowCount: 1 };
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
        const ok = params[0] === tenantId && (params[1] === userA || params[1] === userB);
        return {
          rows: ok
            ? [
                {
                  id: randomUUID(),
                  tenant_id: tenantId,
                  user_id: params[1],
                  role_id: null,
                  status: 'active',
                },
              ]
            : [],
          rowCount: ok ? 1 : 0,
        };
      }
      if (activeSchema !== schemaName) throw new Error(`Missing tenant search_path: ${s}`);

      if (s.includes("to_regclass(format('%I.audit_logs'")) {
        return { rows: [{ tbl: `${schemaName}.audit_logs` }], rowCount: 1 };
      }
      if (s.includes("to_regclass(format('%I.outbox_events'")) {
        return { rows: [{ tbl: `${schemaName}.outbox_events` }], rowCount: 1 };
      }

      // Approvals
      if (s.startsWith('INSERT INTO approval_requests')) {
        const row = {
          id: randomUUID(),
          action_type: params[0],
          resource_type: params[1],
          resource_id: params[2],
          requested_by: params[3],
          status: 'pending',
          reason: params[4],
          metadata: JSON.parse(params[5] || '{}'),
          created_at: new Date().toISOString(),
        };
        store.approvals.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.includes('FROM approval_requests ORDER BY')) {
        return { rows: [...store.approvals.values()], rowCount: store.approvals.size };
      }
      if (s.includes('FROM approval_requests WHERE id = $1 FOR UPDATE')) {
        const row = store.approvals.get(params[0]);
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      if (s.includes('FROM approval_decisions WHERE approval_request_id = ANY')) {
        const ids = new Set(params[0] || []);
        const rows = store.decisions.filter((d) => ids.has(d.approval_request_id));
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('INSERT INTO approval_decisions')) {
        const row = {
          id: randomUUID(),
          approval_request_id: params[0],
          decided_by: params[1],
          decision: params[2],
          note: params[3],
          decided_at: new Date().toISOString(),
        };
        store.decisions.push(row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE approval_requests SET status = $2')) {
        const row = store.approvals.get(params[0]);
        row.status = params[1];
        return { rows: [{ ...row }], rowCount: 1 };
      }

      // Audit logs
      if (s.startsWith('INSERT INTO audit_logs')) {
        const row = {
          id: randomUUID(),
          actor_user_id: params[0],
          actor_type: params[1],
          action: params[2],
          resource_type: params[3],
          resource_id: params[4],
          request_id: params[5],
          metadata: JSON.parse(params[6] || '{}'),
          created_at: new Date().toISOString(),
        };
        store.auditLogs.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes('FROM audit_logs ORDER BY')) {
        return { rows: store.auditLogs, rowCount: store.auditLogs.length };
      }

      // Notifications & preferences
      if (s.includes('FROM notifications WHERE user_id = $1')) {
        const rows = store.notifications.filter((n) => n.user_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (s.includes('FROM notification_preferences WHERE user_id = $1')) {
        const rows = [...store.prefs.values()].filter((p) => p.user_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('INSERT INTO notification_preferences')) {
        const key = `${params[0]}:${params[1]}:${params[2]}`;
        const row = {
          id: store.prefs.get(key)?.id || randomUUID(),
          user_id: params[0],
          channel: params[1],
          event_type: params[2],
          enabled: params[3],
          updated_at: new Date().toISOString(),
        };
        store.prefs.set(key, row);
        return { rows: [row], rowCount: 1 };
      }

      // Webhooks
      if (s.startsWith('INSERT INTO webhook_subscriptions')) {
        const row = {
          id: randomUUID(),
          url: params[0],
          events: params[1],
          signing_secret_hash: params[2],
          signing_secret_hint: params[3],
          status: 'active',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        store.webhooks.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.includes('FROM webhook_subscriptions ORDER BY')) {
        return { rows: [...store.webhooks.values()], rowCount: store.webhooks.size };
      }
      if (s.includes('FROM webhook_subscriptions WHERE id = $1')) {
        const row = store.webhooks.get(params[0]);
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('UPDATE webhook_subscriptions SET')) {
        const row = store.webhooks.get(params[0]);
        const mStatus = s.match(/status = \$(\d+)/);
        if (mStatus) row.status = params[Number(mStatus[1]) - 1];
        const mUrl = s.match(/url = \$(\d+)/);
        if (mUrl) row.url = params[Number(mUrl[1]) - 1];
        row.updated_at = new Date().toISOString();
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.includes('FROM webhook_deliveries WHERE subscription_id = $1')) {
        const rows = store.deliveries.filter((d) => d.subscription_id === params[0]);
        return { rows, rowCount: rows.length };
      }

      // File uploads
      if (s.startsWith('INSERT INTO file_uploads')) {
        const row = {
          id: randomUUID(),
          category: params[0],
          filename: params[1],
          storage_key: params[2],
          mime_type: params[3],
          expected_size_bytes: params[4],
          actual_size_bytes: null,
          sha256: null,
          status: 'pending',
          uploaded_by: params[5],
          created_at: new Date().toISOString(),
          completed_at: null,
        };
        store.uploads.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.includes('FROM file_uploads WHERE id = $1')) {
        const row = store.uploads.get(params[0]);
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('UPDATE file_uploads SET status =')) {
        const row = store.uploads.get(params[0]);
        row.status = 'completed';
        row.actual_size_bytes = params[1];
        row.sha256 = params[2];
        row.completed_at = new Date().toISOString();
        return { rows: [{ ...row }], rowCount: 1 };
      }

      // Integrations
      if (s.startsWith('INSERT INTO integration_connections')) {
        const row = {
          id: randomUUID(),
          provider: params[0],
          display_name: params[1],
          config: JSON.parse(params[2] || '{}'),
          secret_ref: params[3],
          status: 'active',
          created_at: new Date().toISOString(),
          disconnected_at: null,
        };
        store.integrations.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.includes('FROM integration_connections ORDER BY')) {
        return { rows: [...store.integrations.values()], rowCount: store.integrations.size };
      }
      if (s.includes('FROM integration_connections WHERE id = $1')) {
        const row = store.integrations.get(params[0]);
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith("UPDATE integration_connections SET status = 'disconnected'")) {
        const row = store.integrations.get(params[0]);
        row.status = 'disconnected';
        row.secret_ref = null;
        row.disconnected_at = new Date().toISOString();
        return { rows: [{ ...row }], rowCount: 1 };
      }

      // Risk alerts
      if (s.includes('FROM risk_alerts ORDER BY')) {
        return { rows: [...store.riskAlerts.values()], rowCount: store.riskAlerts.size };
      }
      if (s.includes('FROM risk_alerts WHERE id = $1')) {
        const row = store.riskAlerts.get(params[0]);
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('UPDATE risk_alerts SET status = $2')) {
        const row = store.riskAlerts.get(params[0]);
        row.status = params[1];
        row.resolution_note = params[2];
        row.resolved_by = params[3];
        row.resolved_at = new Date().toISOString();
        return { rows: [{ ...row }], rowCount: 1 };
      }

      // Outbox / Inbox (J07 / J08 / J26)
      if (s.includes('FROM outbox_events WHERE published_at IS NULL')) {
        const rows = store.outbox.filter((e) => !e.published_at && e.attempts < 10);
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('UPDATE outbox_events SET published_at = now()')) {
        const e = store.outbox.find((x) => x.id === params[0]);
        if (e) e.published_at = new Date().toISOString();
        return { rows: [], rowCount: 1 };
      }
      if (s.startsWith('UPDATE outbox_events SET attempts = attempts + 1')) {
        const e = store.outbox.find((x) => x.id === params[0]);
        if (e) {
          e.attempts += 1;
          e.last_error = params[1];
        }
        return { rows: [], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO inbox_events')) {
        const key = `${params[0]}:${params[1]}`;
        if (store.inbox.has(key)) return { rows: [], rowCount: 0 };
        store.inbox.add(key);
        return { rows: [{ id: randomUUID() }], rowCount: 1 };
      }
      if (s.startsWith("UPDATE inbox_events SET status = 'processed'")) {
        return { rows: [], rowCount: 1 };
      }

      throw new Error(`Unhandled SQL in operations mock pool: ${s}`);
    }

    return { query, release() {} };
  }

  return {
    tenantId,
    schemaName,
    userA,
    userB,
    store,
    query: (sql, params) => makeClient().query(sql, params),
    connect: async () => makeClient(),
    end: async () => {},
  };
}

test('0009_operations.sql defines all 12 Module 07 tables and safety constraints', async () => {
  const sql = await readFile(join(MIGRATIONS_DIR, 'tenant', '0009_operations.sql'), 'utf8');
  for (const tbl of [
    'approval_requests',
    'approval_decisions',
    'audit_logs',
    'outbox_events',
    'inbox_events',
    'notification_preferences',
    'notifications',
    'webhook_subscriptions',
    'webhook_deliveries',
    'file_uploads',
    'integration_connections',
    'risk_alerts',
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${tbl}\\b`), `Missing table ${tbl}`);
  }
  assert.match(sql, /uq_inbox_events_source_event/);
  assert.match(sql, /ON DELETE RESTRICT/);
  assert.match(sql, /chk_file_uploads_sha256/);
});

test('SSRF guard blocks private, loopback, metadata, credentialed, and internal URLs', () => {
  for (const bad of [
    'http://hooks.example.com/a',
    'https://localhost/hook',
    'https://127.0.0.1/hook',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.5/hook',
    'https://192.168.1.10/hook',
    'https://172.16.0.1/hook',
    'https://[::1]/hook',
    'https://[::ffff:127.0.0.1]/hook',
    'https://user:pass@hooks.example.com/hook',
    'https://service.internal/hook',
  ]) {
    assert.throws(() => assertSafeWebhookUrl(bad, { requireHttps: true }), {
      code: 'SSRF_BLOCKED',
    });
  }
  assert.equal(
    assertSafeWebhookUrl('https://hooks.example.com/axiom', { requireHttps: true }),
    'https://hooks.example.com/axiom',
  );
  const sig = signOutboundWebhook('{"ok":true}', 'whsec_test', 1700000000);
  assert.match(sig, /^t=1700000000,v1=[0-9a-f]{64}$/);
});

test('Phase 9 Operations APIs (AX-132..AX-150) + J07 outbox & J08/J26 inbox dedupe', async () => {
  const pool = createOperationsMockPool();
  const config = loadConfig(buildTestEnv({ NODE_ENV: 'production' }), { loadDotenv: false });
  const container = buildContainer({ config, pool, cache: null, jobProducer: null });
  const server = await startTestServer(createApp(container));

  try {
    const tokenA = await signAccessToken({
      sub: pool.userA,
      email: 'ops-a@acme.test',
      sid: randomUUID(),
      secret: config.JWT_ACCESS_SECRET,
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      ttlSeconds: 600,
    });
    const tokenB = await signAccessToken({
      sub: pool.userB,
      email: 'ops-b@acme.test',
      sid: randomUUID(),
      secret: config.JWT_ACCESS_SECRET,
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      ttlSeconds: 600,
    });

    async function req(method, path, body, token = tokenA) {
      const res = await fetch(`${server.baseUrl}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          'x-tenant-id': pool.tenantId,
          'content-type': 'application/json',
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, body: await res.json() };
    }

    // AX-132..AX-134 Approvals + Segregation of Duties
    const appr = await req('POST', '/api/v1/approval-requests', {
      action_type: 'refund.large',
      resource_type: 'payment',
      reason: 'Customer goodwill refund over threshold',
    });
    assert.equal(appr.status, 201);
    const approvalId = appr.body.data.id;

    const selfApprove = await req(
      'POST',
      `/api/v1/approval-requests/${approvalId}/decisions`,
      { decision: 'approved' },
      tokenA,
    );
    assert.equal(selfApprove.status, 403);
    assert.equal(selfApprove.body.error.code, 'SELF_APPROVAL_FORBIDDEN');

    const peerApprove = await req(
      'POST',
      `/api/v1/approval-requests/${approvalId}/decisions`,
      { decision: 'approved', note: 'Verified with support ticket' },
      tokenB,
    );
    assert.equal(peerApprove.status, 200);
    assert.equal(peerApprove.body.data.status, 'approved');

    const doubleDecide = await req(
      'POST',
      `/api/v1/approval-requests/${approvalId}/decisions`,
      { decision: 'rejected' },
      tokenB,
    );
    assert.equal(doubleDecide.status, 409);

    const listAppr = await req('GET', '/api/v1/approval-requests');
    assert.equal(listAppr.status, 200);
    assert.equal(listAppr.body.data.length, 1);

    // AX-136..AX-138 Notifications & Preferences
    assert.equal((await req('GET', '/api/v1/notifications')).body.data.length, 1);
    const pref = await req('PATCH', '/api/v1/notification-preferences', {
      channel: 'email',
      event_type: 'order.created',
      enabled: false,
    });
    assert.equal(pref.status, 200);
    assert.equal((await req('GET', '/api/v1/notification-preferences')).body.data.length, 1);

    // AX-139..AX-142 Webhook Subscriptions (SSRF + secret emitted once)
    const ssrf = await req('POST', '/api/v1/webhook-subscriptions', {
      url: 'https://169.254.169.254/latest/meta-data',
      events: ['payment.captured'],
    });
    assert.equal(ssrf.status, 422);
    assert.equal(ssrf.body.error.code, 'SSRF_BLOCKED');

    const wh = await req('POST', '/api/v1/webhook-subscriptions', {
      url: 'https://hooks.merchant.example/axiom',
      events: ['payment.captured'],
    });
    assert.equal(wh.status, 201);
    assert.match(wh.body.data.signing_secret, /^whsec_/);
    const subId = wh.body.data.id;

    const listWh = await req('GET', '/api/v1/webhook-subscriptions');
    assert.equal(listWh.status, 200);
    assert.equal(listWh.body.data[0].signing_secret, undefined);
    assert.equal(listWh.body.data[0].signing_secret_hash, undefined);

    const patchWh = await req('PATCH', `/api/v1/webhook-subscriptions/${subId}`, {
      status: 'paused',
    });
    assert.equal(patchWh.status, 200);
    assert.equal(patchWh.body.data.status, 'paused');

    const deliv = await req('GET', `/api/v1/webhook-subscriptions/${subId}/deliveries`);
    assert.equal(deliv.status, 200);

    // AX-143..AX-145 File Uploads (tenant-isolated key + MIME/size guards)
    const badMime = await req('POST', '/api/v1/file-uploads/presign', {
      filename: 'shell.exe',
      mime_type: 'application/x-msdownload',
      size_bytes: 100,
    });
    assert.equal(badMime.status, 400);

    const presign = await req('POST', '/api/v1/file-uploads/presign', {
      category: 'invoices',
      filename: '../../etc/passwd.pdf',
      mime_type: 'application/pdf',
      size_bytes: 1024,
    });
    assert.equal(presign.status, 201);
    const fileId = presign.body.data.id;
    assert.ok(presign.body.data.storage_key.startsWith(`tenants/${pool.tenantId}/invoices/`));
    assert.ok(!presign.body.data.storage_key.includes('..'));

    const oversize = await req('POST', `/api/v1/file-uploads/${fileId}/complete`, {
      actual_size_bytes: 2048,
    });
    assert.equal(oversize.status, 422);

    const doneUpload = await req('POST', `/api/v1/file-uploads/${fileId}/complete`, {
      actual_size_bytes: 512,
      sha256: 'b'.repeat(64),
    });
    assert.equal(doneUpload.status, 200);
    assert.equal(doneUpload.body.data.status, 'completed');

    const getUpload = await req('GET', `/api/v1/file-uploads/${fileId}`);
    assert.equal(getUpload.status, 200);
    assert.equal(getUpload.body.data.sha256, 'b'.repeat(64));

    const dupUpload = await req('POST', `/api/v1/file-uploads/${fileId}/complete`, {});
    assert.equal(dupUpload.status, 409);

    // AX-146..AX-148 Integration Connections (secret_ref masked)
    const conn = await req('POST', '/api/v1/integration-connections', {
      provider: 'tally',
      display_name: 'Tally Books',
      secret_ref: 'vault://prod/tally-key',
    });
    assert.equal(conn.status, 201);
    assert.equal(conn.body.data.has_secret_ref, true);
    assert.equal(conn.body.data.secret_ref, undefined);
    const connId = conn.body.data.id;

    assert.equal((await req('GET', '/api/v1/integration-connections')).body.data.length, 1);
    const disc = await req('POST', `/api/v1/integration-connections/${connId}/disconnect`);
    assert.equal(disc.status, 200);
    assert.equal(disc.body.data.status, 'disconnected');
    assert.equal(disc.body.data.has_secret_ref, false);
    assert.equal(
      (await req('POST', `/api/v1/integration-connections/${connId}/disconnect`)).status,
      409,
    );

    // AX-149..AX-150 Risk Alerts
    const alerts = await req('GET', '/api/v1/risk-alerts');
    assert.equal(alerts.status, 200);
    const alertId = alerts.body.data[0].id;
    const resolved = await req('POST', `/api/v1/risk-alerts/${alertId}/resolve`, {
      status: 'resolved',
      resolution_note: 'Legitimate batch recall',
    });
    assert.equal(resolved.status, 200);
    assert.equal(resolved.body.data.status, 'resolved');
    assert.equal(
      (await req('POST', `/api/v1/risk-alerts/${alertId}/resolve`, { status: 'dismissed' })).status,
      409,
    );

    // Wait one micro-tick for async persistent audit_logs fire-and-forget writes
    await new Promise((r) => setTimeout(r, 20));
    const logs = await req('GET', '/api/v1/audit-logs');
    assert.equal(logs.status, 200);
    assert.ok(logs.body.data.some((l) => l.action === 'approval_request.created'));
    assert.ok(logs.body.data.some((l) => l.action === 'risk_alert.resolved'));

    // J07 Outbox publisher test (success + transient failure retry tracking)
    const evOk = {
      id: randomUUID(),
      aggregate_type: 'payment',
      aggregate_id: randomUUID(),
      event_type: 'payment.captured',
      payload: { amount: '500.00' },
      attempts: 0,
      published_at: null,
      last_error: null,
    };
    const evFail = {
      id: randomUUID(),
      aggregate_type: 'payment',
      aggregate_id: randomUUID(),
      event_type: 'payment.failed_sink',
      payload: {},
      attempts: 0,
      published_at: null,
      last_error: null,
    };
    pool.store.outbox.push(evOk, evFail);
    const proc = createOperationsProcessor({
      pool,
      logger: { info() {}, warn() {}, error() {} },
      async publishEvent(env) {
        if (env.event_type === 'payment.failed_sink') throw new Error('downstream timeout');
      },
    });
    const outboxResult = await proc({ name: JobNames.OUTBOX_POLL });
    assert.deepEqual(outboxResult, { published: 1, failed: 1 });
    assert.ok(evOk.published_at);
    assert.equal(evFail.attempts, 1);
    assert.equal(evFail.last_error, 'downstream timeout');

    // J08 / J26 Inbox deduplication
    let calls = 0;
    const first = await processWithInboxDedupe({
      pool,
      tenantSchema: pool.schemaName,
      source: 'gateway_webhook',
      eventId: 'evt_123',
      eventType: 'payment.captured',
      payload: { id: 'p1' },
      handler: async () => {
        calls += 1;
        return 'ok';
      },
    });
    const replay = await processWithInboxDedupe({
      pool,
      tenantSchema: pool.schemaName,
      source: 'gateway_webhook',
      eventId: 'evt_123',
      eventType: 'payment.captured',
      payload: { id: 'p1' },
      handler: async () => {
        calls += 1;
        return 'dup';
      },
    });
    assert.equal(first.processed, true);
    assert.equal(first.deduplicated, false);
    assert.equal(replay.processed, false);
    assert.equal(replay.deduplicated, true);
    assert.equal(calls, 1);
  } finally {
    await server.close();
  }
});

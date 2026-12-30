import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig } from '@axiom/config';
import { MIGRATIONS_DIR, deriveTenantSchemaName } from '@axiom/database';
import { sha256Hex, signAccessToken } from '@axiom/security';
import { buildTestEnv, startTestServer } from '@axiom/testing';
import { buildContainer } from '../src/bootstrap/index.js';
import { createApp } from '../src/app.js';

/**
 * Schema-isolated in-memory mock PostgreSQL pool supporting `SET LOCAL search_path`
 * across multiple tenant schemas so cross-tenant isolation, IDOR, pagination, and
 * order-referenced address deletion protection can be tested end-to-end over HTTP.
 */
function createMultiTenantCustomersPool() {
  const tenantAId = '11111111-1111-4111-8111-111111111111';
  const tenantBId = '22222222-2222-4222-8222-222222222222';
  const schemaA = deriveTenantSchemaName('acme', tenantAId);
  const schemaB = deriveTenantSchemaName('beta', tenantBId);

  const userAId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const userBId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  const tenants = new Map([
    [
      tenantAId,
      {
        id: tenantAId,
        slug: 'acme',
        schema_name: schemaA,
        business_name: 'Acme',
        status: 'active',
      },
    ],
    [
      tenantBId,
      {
        id: tenantBId,
        slug: 'beta',
        schema_name: schemaB,
        business_name: 'Beta',
        status: 'active',
      },
    ],
  ]);

  const memberships = [
    { id: randomUUID(), tenant_id: tenantAId, user_id: userAId, role_id: null, status: 'active' },
    { id: randomUUID(), tenant_id: tenantBId, user_id: userBId, role_id: null, status: 'active' },
  ];

  const readOnlyApiKeyRaw = 'axm_test_customers_readonly_key_0001';
  const apiKeys = new Map([
    [
      sha256Hex(readOnlyApiKeyRaw),
      {
        id: randomUUID(),
        tenant_id: tenantAId,
        created_by: userAId,
        key_hash: sha256Hex(readOnlyApiKeyRaw),
        scopes: ['customers.read', 'customer_addresses.read'],
        revoked_at: null,
      },
    ],
  ]);

  /** @type {Record<string, { customers: Map<string, any>, addresses: Map<string, any>, ordersRef: Set<string>, hasOrdersTable: boolean }>} */
  const schemas = {
    [schemaA]: {
      customers: new Map(),
      addresses: new Map(),
      ordersRef: new Set(),
      hasOrdersTable: false,
    },
    [schemaB]: {
      customers: new Map(),
      addresses: new Map(),
      ordersRef: new Set(),
      hasOrdersTable: false,
    },
  };

  function makeClient() {
    let activeSchema = null;

    async function query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();

      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK') {
        if (s === 'COMMIT' || s === 'ROLLBACK') activeSchema = null;
        return { rows: [], rowCount: 0 };
      }
      if (s.startsWith('SET LOCAL search_path TO')) {
        const match = s.match(/SET LOCAL search_path TO "([^"]+)"/);
        if (!match || !schemas[match[1]]) {
          throw new Error(`Invalid schema in search_path: ${s}`);
        }
        activeSchema = match[1];
        return { rows: [], rowCount: 0 };
      }

      // Platform queries
      if (s.includes('FROM platform.tenants WHERE id = $1')) {
        const t = tenants.get(params[0]);
        return { rows: t ? [t] : [], rowCount: t ? 1 : 0 };
      }
      if (s.includes('FROM platform.memberships m LEFT JOIN platform.roles r')) {
        const m = memberships.find((x) => x.tenant_id === params[0] && x.user_id === params[1]);
        return { rows: m ? [{ ...m, role_name: null }] : [], rowCount: m ? 1 : 0 };
      }
      if (s.includes('FROM platform.api_keys WHERE key_hash = $1')) {
        const k = apiKeys.get(params[0]);
        return { rows: k ? [k] : [], rowCount: k ? 1 : 0 };
      }

      // Ensure tenant schema is pinned for all customer queries!
      if (!activeSchema || !schemas[activeSchema]) {
        throw new Error(`Customer query executed without SET LOCAL search_path! SQL: ${s}`);
      }
      const store = schemas[activeSchema];

      // customers
      if (s.includes('FROM customers WHERE lower(email) = lower($1)')) {
        const row = [...store.customers.values()].find(
          (c) => c.email.toLowerCase() === String(params[0]).toLowerCase(),
        );
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (s.includes('FROM customers WHERE id = $1')) {
        const row = store.customers.get(params[0]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('SELECT id, email, first_name, last_name, phone, status FROM customers')) {
        let rows = [...store.customers.values()].sort((a, b) => a.id.localeCompare(b.id));
        const statusIdx = s.match(/status = \$(\d+)/);
        const likeIdx = s.match(/lower\(email\) LIKE \$(\d+)/);
        const cursorIdx = s.match(/id > \$(\d+)/);
        const limitIdx = s.match(/LIMIT \$(\d+)/);

        if (statusIdx) rows = rows.filter((r) => r.status === params[Number(statusIdx[1]) - 1]);
        if (likeIdx) {
          const needle = String(params[Number(likeIdx[1]) - 1]).replace(/%/g, '');
          rows = rows.filter(
            (r) =>
              r.email.toLowerCase().includes(needle) ||
              r.first_name.toLowerCase().includes(needle) ||
              (r.last_name || '').toLowerCase().includes(needle),
          );
        }
        if (cursorIdx) rows = rows.filter((r) => r.id > params[Number(cursorIdx[1]) - 1]);
        const limit = limitIdx ? Number(params[Number(limitIdx[1]) - 1]) : 26;
        rows = rows.slice(0, limit);
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('INSERT INTO customers')) {
        const [email, first_name, last_name, phone, status] = params;
        const row = { id: randomUUID(), email, first_name, last_name, phone, status };
        store.customers.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('UPDATE customers SET')) {
        const row = store.customers.get(params[0]);
        if (!row) return { rows: [], rowCount: 0 };
        const mEmail = s.match(/email = \$(\d+)/);
        const mFirst = s.match(/first_name = \$(\d+)/);
        const mLast = s.match(/last_name = \$(\d+)/);
        const mPhone = s.match(/phone = \$(\d+)/);
        const mStatus = s.match(/status = \$(\d+)/);
        if (mEmail) row.email = params[Number(mEmail[1]) - 1];
        if (mFirst) row.first_name = params[Number(mFirst[1]) - 1];
        if (mLast) row.last_name = params[Number(mLast[1]) - 1];
        if (mPhone) row.phone = params[Number(mPhone[1]) - 1];
        if (mStatus) row.status = params[Number(mStatus[1]) - 1];
        return { rows: [row], rowCount: 1 };
      }

      // customer_addresses
      if (s.includes('FROM customer_addresses WHERE customer_id = $1')) {
        const rows = [...store.addresses.values()]
          .filter((a) => a.customer_id === params[0])
          .slice(0, params[1] || 25);
        return { rows, rowCount: rows.length };
      }
      if (s.includes('FROM customer_addresses WHERE id = $1 AND customer_id = $2')) {
        const row = store.addresses.get(params[0]);
        if (!row || row.customer_id !== params[1]) return { rows: [], rowCount: 0 };
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO customer_addresses')) {
        const [customer_id, line1, city, state, postal_code, country_code] = params;
        const row = {
          id: randomUUID(),
          customer_id,
          line1,
          city,
          state,
          postal_code,
          country_code,
        };
        store.addresses.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('UPDATE customer_addresses SET')) {
        const row = store.addresses.get(params[0]);
        if (!row || row.customer_id !== params[1]) return { rows: [], rowCount: 0 };
        const mLine1 = s.match(/line1 = \$(\d+)/);
        const mCity = s.match(/city = \$(\d+)/);
        const mState = s.match(/state = \$(\d+)/);
        const mPostal = s.match(/postal_code = \$(\d+)/);
        const mCountry = s.match(/country_code = \$(\d+)/);
        if (mLine1) row.line1 = params[Number(mLine1[1]) - 1];
        if (mCity) row.city = params[Number(mCity[1]) - 1];
        if (mState) row.state = params[Number(mState[1]) - 1];
        if (mPostal) row.postal_code = params[Number(mPostal[1]) - 1];
        if (mCountry) row.country_code = params[Number(mCountry[1]) - 1];
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes("to_regclass(format('%I.orders'")) {
        return {
          rows: [{ orders_table: store.hasOrdersTable ? `${activeSchema}.orders` : null }],
          rowCount: 1,
        };
      }
      if (s.includes('FROM orders WHERE shipping_address_id = $1')) {
        const hit = store.ordersRef.has(params[0]);
        return { rows: hit ? [{ '?column?': 1 }] : [], rowCount: hit ? 1 : 0 };
      }
      if (s.startsWith('DELETE FROM customer_addresses WHERE id = $1 AND customer_id = $2')) {
        const row = store.addresses.get(params[0]);
        if (!row || row.customer_id !== params[1]) return { rows: [], rowCount: 0 };
        store.addresses.delete(params[0]);
        return { rows: [{ id: row.id }], rowCount: 1 };
      }

      throw new Error(`Unhandled SQL in customers mock pool: ${s}`);
    }

    return { query, release() {} };
  }

  return {
    tenantAId,
    tenantBId,
    userAId,
    userBId,
    schemaA,
    schemas,
    readOnlyApiKeyRaw,
    async query(sql, params) {
      return makeClient().query(sql, params);
    },
    async connect() {
      return makeClient();
    },
    async end() {},
  };
}

test('Phase 2 tenant migration SQL contains customers & customer_addresses with constraints', async () => {
  const sql = await readFile(join(MIGRATIONS_DIR, 'tenant', '0002_customers.sql'), 'utf8');
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS customers'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS customer_addresses'));
  assert.ok(sql.includes('REFERENCES customers(id) ON DELETE RESTRICT'));
  assert.ok(sql.includes("country_code ~ '^[A-Z]{2}$'"));
  assert.ok(sql.includes('uq_customers_email_lower'));
});

test('Phase 2 Customers — all 8 APIs (AX-026..AX-033), IDOR, cross-tenant, order safety & audit', async () => {
  const pool = createMultiTenantCustomersPool();
  const auditEvents = [];
  const config = loadConfig(buildTestEnv(), { loadDotenv: false });

  const container = buildContainer({
    config,
    pool,
    cache: null,
    jobProducer: null,
    auditRecorder: {
      record(evt) {
        auditEvents.push(evt);
      },
    },
  });

  const srv = await startTestServer(createApp(container));

  const tokenA = await signAccessToken({
    sub: pool.userAId,
    email: 'merchant-a@example.com',
    sid: randomUUID(),
    secret: config.JWT_ACCESS_SECRET,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
    ttlSeconds: 600,
  });
  const tokenB = await signAccessToken({
    sub: pool.userBId,
    email: 'merchant-b@example.com',
    sid: randomUUID(),
    secret: config.JWT_ACCESS_SECRET,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
    ttlSeconds: 600,
  });

  async function req(method, path, { token, apiKey, tenantId, body } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    if (apiKey) headers['x-api-key'] = apiKey;
    if (tenantId) headers['x-tenant-id'] = tenantId;
    const res = await fetch(`${srv.baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, body: json };
  }

  try {
    // Reject unauthenticated & missing tenant header
    assert.equal((await req('GET', '/api/v1/customers')).status, 401);
    assert.equal((await req('GET', '/api/v1/customers', { token: tokenA })).status, 400);

    // Reject _documentation_pending placeholder
    const badPlaceholder = await req('POST', '/api/v1/customers', {
      token: tokenA,
      tenantId: pool.tenantAId,
      body: { _documentation_pending: 'reject-me' },
    });
    assert.equal(badPlaceholder.status, 400);

    // AX-027 Create customers in Tenant A
    const c1 = await req('POST', '/api/v1/customers', {
      token: tokenA,
      tenantId: pool.tenantAId,
      body: {
        email: 'AARAV@Example.com',
        first_name: 'Aarav',
        last_name: 'Shah',
        phone: '+91 98765 43210',
      },
    });
    assert.equal(c1.status, 201);
    assert.equal(c1.body.data.email, 'aarav@example.com');
    const c1Id = c1.body.data.id;

    // Duplicate email (case-insensitive) -> 409
    const dup = await req('POST', '/api/v1/customers', {
      token: tokenA,
      tenantId: pool.tenantAId,
      body: { email: 'aarav@example.com', first_name: 'Dup' },
    });
    assert.equal(dup.status, 409);

    const c2 = await req('POST', '/api/v1/customers', {
      token: tokenA,
      tenantId: pool.tenantAId,
      body: { email: 'diya@example.com', first_name: 'Diya', status: 'inactive' },
    });
    assert.equal(c2.status, 201);
    const c2Id = c2.body.data.id;

    // Invalid phone -> 400
    const badPhone = await req('POST', '/api/v1/customers', {
      token: tokenA,
      tenantId: pool.tenantAId,
      body: { email: 'bad@example.com', first_name: 'Bad', phone: 'not-a-phone!' },
    });
    assert.equal(badPhone.status, 400);

    // AX-026 List customers with pagination & filters
    const page1 = await req('GET', '/api/v1/customers?limit=1', {
      token: tokenA,
      tenantId: pool.tenantAId,
    });
    assert.equal(page1.status, 200);
    assert.equal(page1.body.data.length, 1);
    assert.equal(page1.body.meta.has_more, true);
    assert.ok(page1.body.meta.next_cursor);

    const page2 = await req(
      'GET',
      `/api/v1/customers?limit=1&cursor=${page1.body.meta.next_cursor}`,
      {
        token: tokenA,
        tenantId: pool.tenantAId,
      },
    );
    assert.equal(page2.status, 200);
    assert.equal(page2.body.data.length, 1);
    assert.notEqual(page2.body.data[0].id, page1.body.data[0].id);

    const filtered = await req('GET', '/api/v1/customers?status=inactive&q=diya', {
      token: tokenA,
      tenantId: pool.tenantAId,
    });
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.data.length, 1);
    assert.equal(filtered.body.data[0].id, c2Id);

    // Cross-tenant protection: User B denied on Tenant A, and sees 0 customers in Tenant B
    const bOnA = await req('GET', `/api/v1/customers/${c1Id}`, {
      token: tokenB,
      tenantId: pool.tenantAId,
    });
    assert.equal(bOnA.status, 403);

    const bOwnSchema = await req('GET', `/api/v1/customers/${c1Id}`, {
      token: tokenB,
      tenantId: pool.tenantBId,
    });
    assert.equal(bOwnSchema.status, 404);

    // API key scope enforcement: read-only key allowed GET, denied POST
    const keyRead = await req('GET', `/api/v1/customers/${c1Id}`, {
      apiKey: pool.readOnlyApiKeyRaw,
      tenantId: pool.tenantAId,
    });
    assert.equal(keyRead.status, 200);

    const keyWrite = await req('POST', '/api/v1/customers', {
      apiKey: pool.readOnlyApiKeyRaw,
      tenantId: pool.tenantAId,
      body: { email: 'blocked@example.com', first_name: 'Blocked' },
    });
    assert.equal(keyWrite.status, 403);

    // AX-028 Read & AX-029 Update customer
    const read1 = await req('GET', `/api/v1/customers/${c1Id}`, {
      token: tokenA,
      tenantId: pool.tenantAId,
    });
    assert.equal(read1.status, 200);

    const upd1 = await req('PATCH', `/api/v1/customers/${c1Id}`, {
      token: tokenA,
      tenantId: pool.tenantAId,
      body: { first_name: 'Aarav Updated', last_name: null },
    });
    assert.equal(upd1.status, 200);
    assert.equal(upd1.body.data.first_name, 'Aarav Updated');
    assert.equal(upd1.body.data.last_name, null);

    // Empty PATCH rejected
    const emptyPatch = await req('PATCH', `/api/v1/customers/${c1Id}`, {
      token: tokenA,
      tenantId: pool.tenantAId,
      body: {},
    });
    assert.equal(emptyPatch.status, 400);

    // AX-031 Create address (lowercased country code normalized to uppercase ISO-2)
    const badCountry = await req('POST', `/api/v1/customers/${c1Id}/addresses`, {
      token: tokenA,
      tenantId: pool.tenantAId,
      body: { line1: '22 Market Rd', city: 'Ahmedabad', country_code: 'IND' },
    });
    assert.equal(badCountry.status, 400);

    const addr1 = await req('POST', `/api/v1/customers/${c1Id}/addresses`, {
      token: tokenA,
      tenantId: pool.tenantAId,
      body: {
        line1: '22 Market Road',
        city: 'Ahmedabad',
        state: 'Gujarat',
        postal_code: '380001',
        country_code: 'in',
      },
    });
    assert.equal(addr1.status, 201);
    assert.equal(addr1.body.data.country_code, 'IN');
    const addr1Id = addr1.body.data.id;

    // AX-030 List addresses
    const listAddr = await req('GET', `/api/v1/customers/${c1Id}/addresses`, {
      token: tokenA,
      tenantId: pool.tenantAId,
    });
    assert.equal(listAddr.status, 200);
    assert.equal(listAddr.body.data.length, 1);

    // IDOR protection: cannot update or delete Customer 1's address through Customer 2's URL!
    const idorPatch = await req('PATCH', `/api/v1/customers/${c2Id}/addresses/${addr1Id}`, {
      token: tokenA,
      tenantId: pool.tenantAId,
      body: { city: 'Stolen' },
    });
    assert.equal(idorPatch.status, 404);

    const idorDel = await req('DELETE', `/api/v1/customers/${c2Id}/addresses/${addr1Id}`, {
      token: tokenA,
      tenantId: pool.tenantAId,
    });
    assert.equal(idorDel.status, 404);

    // AX-032 Update address
    const patchAddr = await req('PATCH', `/api/v1/customers/${c1Id}/addresses/${addr1Id}`, {
      token: tokenA,
      tenantId: pool.tenantAId,
      body: { city: 'Gandhinagar', postal_code: '382010' },
    });
    assert.equal(patchAddr.status, 200);
    assert.equal(patchAddr.body.data.city, 'Gandhinagar');

    // AX-033 Safe deletion refusal when referenced by an existing order
    pool.schemas[pool.schemaA].hasOrdersTable = true;
    pool.schemas[pool.schemaA].ordersRef.add(addr1Id);
    const delBlocked = await req('DELETE', `/api/v1/customers/${c1Id}/addresses/${addr1Id}`, {
      token: tokenA,
      tenantId: pool.tenantAId,
    });
    assert.equal(delBlocked.status, 409);
    assert.equal(delBlocked.body.error.code, 'ADDRESS_IN_USE');

    // Once unreferenced, deletion returns 204
    pool.schemas[pool.schemaA].ordersRef.delete(addr1Id);
    const delOk = await req('DELETE', `/api/v1/customers/${c1Id}/addresses/${addr1Id}`, {
      token: tokenA,
      tenantId: pool.tenantAId,
    });
    assert.equal(delOk.status, 204);

    // Verify PII-safe audit records were emitted for all mutations
    assert.deepEqual(
      auditEvents.map((e) => e.action),
      [
        'customer.created',
        'customer.created',
        'customer.updated',
        'customer_address.created',
        'customer_address.updated',
        'customer_address.deleted',
      ],
    );
    const serialized = JSON.stringify(auditEvents);
    assert.equal(serialized.includes('aarav@example.com'), false);
    assert.equal(serialized.includes('98765'), false);
    assert.equal(serialized.includes('22 Market Road'), false);
  } finally {
    await srv.close();
    await container.close();
  }
});

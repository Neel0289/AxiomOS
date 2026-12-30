import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '@axiom/config';
import { buildTestEnv, createMemoryEmailAdapter, startTestServer } from '@axiom/testing';
import { buildContainer } from '../src/bootstrap/index.js';
import { createApp } from '../src/app.js';

/**
 * Stateful in-memory PostgreSQL pool stub implementing the exact SQL queries
 * used by Module 01 Identity repositories so all 25 APIs (AX-001..AX-025)
 * can be verified end-to-end over real HTTP without mutating any live DB.
 */
function createFakePlatformPool() {
  const tenants = new Map();
  const users = new Map();
  const memberships = new Map();
  const roles = new Map();
  const permissions = new Map();
  const rolePermissions = new Set();
  const sessions = new Map();
  const apiKeys = new Map();
  const invitations = new Map();

  // Seed provisional permission rows for role-permission assignment tests
  for (const code of ['tenants.read', 'tenants.update', 'memberships.read', 'orders.read']) {
    const id = randomUUID();
    permissions.set(id, { id, code, description: code });
  }

  async function query(sql, params = []) {
    const s = sql.replace(/\s+/g, ' ').trim();

    if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.startsWith('SET LOCAL')) {
      return { rows: [], rowCount: 0 };
    }
    if (s === 'SELECT 1 AS ok') {
      return { rows: [{ ok: 1 }], rowCount: 1 };
    }
    if (
      s.startsWith('CREATE SCHEMA') ||
      s.startsWith('CREATE TABLE') ||
      s.includes('CREATE TABLE IF NOT EXISTS tenant_metadata') ||
      s.includes('CREATE TABLE IF NOT EXISTS customers') ||
      s.includes('CREATE TABLE IF NOT EXISTS categories') ||
      s.includes('CREATE TABLE IF NOT EXISTS carts') ||
      s.includes('CREATE TABLE IF NOT EXISTS warehouses') ||
      s.includes('CREATE TABLE IF NOT EXISTS idempotency_records') ||
      s.includes('CREATE TABLE IF NOT EXISTS financial_accounts') ||
      s.includes('CREATE TABLE IF NOT EXISTS invoices') ||
      s.includes('CREATE TABLE IF NOT EXISTS approval_requests') ||
      s.includes('CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_email_lower') ||
      s.includes('schema_migrations')
    ) {
      if (s.startsWith('SELECT version, checksum')) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    }
    if (s.startsWith('INSERT INTO "tenant_')) {
      return { rows: [], rowCount: 1 };
    }

    // Users
    if (s.includes('FROM platform.users WHERE email = $1')) {
      const email = String(params[0]).toLowerCase();
      const row = [...users.values()].find((u) => u.email.toLowerCase() === email);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (s.includes('FROM platform.users WHERE id = $1')) {
      const row = users.get(params[0]);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith('INSERT INTO platform.users')) {
      const [email, password_hash] = params;
      const row = {
        id: randomUUID(),
        email,
        password_hash,
        email_verified_at: null,
        status: 'active',
        created_at: new Date().toISOString(),
      };
      users.set(row.id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith('UPDATE platform.users SET email_verified_at = now()')) {
      const row = users.get(params[0]);
      if (!row || row.email_verified_at !== null) return { rows: [], rowCount: 0 };
      row.email_verified_at = new Date().toISOString();
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith('UPDATE platform.users SET password_hash = $2')) {
      const row = users.get(params[0]);
      if (!row) return { rows: [], rowCount: 0 };
      row.password_hash = params[1];
      return { rows: [row], rowCount: 1 };
    }

    // Sessions
    if (s.startsWith('INSERT INTO platform.sessions')) {
      const [id, user_id, refresh_token_hash, expires_at] = params;
      const row = { id, user_id, refresh_token_hash, expires_at, revoked_at: null };
      sessions.set(id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes('FROM platform.sessions WHERE id = $1 FOR UPDATE')) {
      const row = sessions.get(params[0]);
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith('UPDATE platform.sessions SET refresh_token_hash = $2')) {
      const row = sessions.get(params[0]);
      if (!row || row.revoked_at !== null) return { rows: [], rowCount: 0 };
      row.refresh_token_hash = params[1];
      row.expires_at = params[2];
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith('UPDATE platform.sessions SET revoked_at = COALESCE(revoked_at, now())')) {
      const row = sessions.get(params[0]);
      if (!row || row.user_id !== params[1]) return { rows: [], rowCount: 0 };
      row.revoked_at = row.revoked_at || new Date().toISOString();
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith('UPDATE platform.sessions SET revoked_at = now() WHERE user_id = $1')) {
      let count = 0;
      for (const row of sessions.values()) {
        if (row.user_id === params[0] && row.revoked_at === null) {
          row.revoked_at = new Date().toISOString();
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }

    // Tenants
    if (s.includes('FROM platform.tenants t JOIN platform.memberships m')) {
      const rows = [];
      for (const m of memberships.values()) {
        if (m.user_id === params[0] && m.status === 'active') {
          const t = tenants.get(m.tenant_id);
          if (t) {
            rows.push({
              ...t,
              membership_id: m.id,
              role_id: m.role_id,
              membership_status: m.status,
              joined_at: m.joined_at,
            });
          }
        }
      }
      return { rows: rows.slice(0, params[1] || 25), rowCount: rows.length };
    }
    if (s.includes('FROM platform.tenants WHERE id = $1')) {
      const row = tenants.get(params[0]);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (s.includes('FROM platform.tenants WHERE slug = $1')) {
      const row = [...tenants.values()].find((t) => t.slug === params[0]);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith('INSERT INTO platform.tenants')) {
      const [id, slug, schema_name, business_name, status] = params;
      const row = {
        id,
        slug,
        schema_name,
        business_name,
        status,
        created_at: new Date().toISOString(),
      };
      tenants.set(id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith('UPDATE platform.tenants SET status = $2')) {
      const row = tenants.get(params[0]);
      if (!row) return { rows: [], rowCount: 0 };
      row.status = params[1];
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith('UPDATE platform.tenants SET')) {
      const row = tenants.get(params[0]);
      if (!row) return { rows: [], rowCount: 0 };
      const matchBiz = s.match(/business_name = \$(\d+)/);
      const matchSlug = s.match(/slug = \$(\d+)/);
      if (matchBiz) row.business_name = params[Number(matchBiz[1]) - 1];
      if (matchSlug) row.slug = params[Number(matchSlug[1]) - 1];
      return { rows: [row], rowCount: 1 };
    }

    // Memberships
    if (
      s.startsWith(
        'INSERT INTO platform.memberships (tenant_id, user_id, role_id, status) VALUES ($1, $2, NULL',
      )
    ) {
      const [tenant_id, user_id] = params;
      const row = {
        id: randomUUID(),
        tenant_id,
        user_id,
        role_id: null,
        status: 'active',
        joined_at: new Date().toISOString(),
      };
      memberships.set(row.id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes('ON CONFLICT (tenant_id, user_id)')) {
      const [tenant_id, user_id, role_id] = params;
      const existing = [...memberships.values()].find(
        (m) => m.tenant_id === tenant_id && m.user_id === user_id,
      );
      if (existing) {
        existing.role_id = role_id ?? existing.role_id;
        existing.status = 'active';
        return { rows: [existing], rowCount: 1 };
      }
      const row = {
        id: randomUUID(),
        tenant_id,
        user_id,
        role_id: role_id ?? null,
        status: 'active',
        joined_at: new Date().toISOString(),
      };
      memberships.set(row.id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes('FROM platform.memberships m JOIN platform.tenants t')) {
      const rows = [];
      for (const m of memberships.values()) {
        if (m.user_id === params[0] && m.status === 'active') {
          const t = tenants.get(m.tenant_id);
          const r = m.role_id ? roles.get(m.role_id) : null;
          rows.push({
            ...m,
            tenant_slug: t?.slug,
            business_name: t?.business_name,
            tenant_status: t?.status,
            role_name: r?.name ?? null,
          });
        }
      }
      return { rows, rowCount: rows.length };
    }
    if (s.includes('FROM platform.memberships m LEFT JOIN platform.roles r')) {
      const row = [...memberships.values()].find(
        (m) => m.tenant_id === params[0] && m.user_id === params[1],
      );
      if (!row) return { rows: [], rowCount: 0 };
      const r = row.role_id ? roles.get(row.role_id) : null;
      return { rows: [{ ...row, role_name: r?.name ?? null }], rowCount: 1 };
    }
    if (s.includes('FROM platform.memberships m JOIN platform.users u')) {
      const rows = [...memberships.values()]
        .filter((m) => m.tenant_id === params[0])
        .map((m) => {
          const u = users.get(m.user_id);
          const r = m.role_id ? roles.get(m.role_id) : null;
          return { ...m, email: u?.email, user_status: u?.status, role_name: r?.name ?? null };
        });
      return { rows: rows.slice(0, params[1] || 25), rowCount: rows.length };
    }
    if (s.includes('FROM platform.memberships WHERE id = $1 AND tenant_id = $2')) {
      const row = memberships.get(params[0]);
      if (!row || row.tenant_id !== params[1]) return { rows: [], rowCount: 0 };
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith('UPDATE platform.memberships SET')) {
      const row = memberships.get(params[0]);
      if (!row || row.tenant_id !== params[1]) return { rows: [], rowCount: 0 };
      const matchRole = s.match(/role_id = \$(\d+)/);
      const matchStatus = s.match(/status = \$(\d+)/);
      if (matchRole) row.role_id = params[Number(matchRole[1]) - 1];
      if (matchStatus) row.status = params[Number(matchStatus[1]) - 1];
      return { rows: [row], rowCount: 1 };
    }

    // Roles & permissions
    if (s.includes('FROM platform.role_permissions rp JOIN platform.permissions p')) {
      const rows = [];
      for (const pair of rolePermissions) {
        const [rId, pId] = pair.split(':');
        if (rId === params[0]) {
          rows.push({ code: permissions.get(pId)?.code });
        }
      }
      return { rows, rowCount: rows.length };
    }
    if (s.includes('array_agg(p.code')) {
      const rows = [...roles.values()]
        .filter((r) => r.tenant_id === params[0] || r.tenant_id === null)
        .map((r) => ({
          ...r,
          permissions: [...rolePermissions]
            .filter((pair) => pair.startsWith(`${r.id}:`))
            .map((pair) => permissions.get(pair.split(':')[1])?.code)
            .sort(),
        }));
      return { rows, rowCount: rows.length };
    }
    if (s.startsWith('INSERT INTO platform.roles')) {
      const [tenant_id, name] = params;
      const row = { id: randomUUID(), tenant_id, name, is_system: false };
      roles.set(row.id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes('FROM platform.roles WHERE id = $1 AND tenant_id = $2')) {
      const row = roles.get(params[0]);
      if (!row || row.tenant_id !== params[1]) return { rows: [], rowCount: 0 };
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes('FROM platform.roles WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)')) {
      const row = roles.get(params[0]);
      if (!row || (row.tenant_id !== params[1] && row.tenant_id !== null)) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes('FROM platform.permissions WHERE code = ANY')) {
      const codes = new Set(params[0]);
      const rows = [...permissions.values()].filter((p) => codes.has(p.code));
      return { rows, rowCount: rows.length };
    }
    if (s.startsWith('DELETE FROM platform.role_permissions WHERE role_id = $1')) {
      for (const pair of [...rolePermissions]) {
        if (pair.startsWith(`${params[0]}:`)) rolePermissions.delete(pair);
      }
      return { rows: [], rowCount: 1 };
    }
    if (s.startsWith('INSERT INTO platform.role_permissions')) {
      rolePermissions.add(`${params[0]}:${params[1]}`);
      return { rows: [], rowCount: 1 };
    }

    // Invitations
    if (s.startsWith('INSERT INTO platform.invitations')) {
      const [tenant_id, invited_by, role_id, email, token_hash, expires_at] = params;
      const row = {
        id: randomUUID(),
        tenant_id,
        invited_by,
        role_id,
        email,
        token_hash,
        expires_at,
      };
      invitations.set(row.id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes('FROM platform.invitations WHERE token_hash = $1')) {
      const row = [...invitations.values()].find((i) => i.token_hash === params[0]);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith('DELETE FROM platform.invitations WHERE id = $1')) {
      invitations.delete(params[0]);
      return { rows: [], rowCount: 1 };
    }

    // API Keys
    if (s.includes('FROM platform.api_keys WHERE key_hash = $1')) {
      const row = [...apiKeys.values()].find((k) => k.key_hash === params[0]);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (s.includes('FROM platform.api_keys WHERE tenant_id = $1')) {
      const rows = [...apiKeys.values()].filter((k) => k.tenant_id === params[0]);
      return { rows: rows.slice(0, params[1] || 25), rowCount: rows.length };
    }
    if (s.startsWith('INSERT INTO platform.api_keys')) {
      const [tenant_id, created_by, key_hash, scopesJson] = params;
      const row = {
        id: randomUUID(),
        tenant_id,
        created_by,
        key_hash,
        scopes: JSON.parse(scopesJson),
        revoked_at: null,
      };
      apiKeys.set(row.id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.startsWith('UPDATE platform.api_keys SET revoked_at = COALESCE')) {
      const row = apiKeys.get(params[0]);
      if (!row || row.tenant_id !== params[1]) return { rows: [], rowCount: 0 };
      row.revoked_at = row.revoked_at || new Date().toISOString();
      return { rows: [row], rowCount: 1 };
    }

    throw new Error(`Unhandled SQL in fake pool: ${s}`);
  }

  return {
    query,
    async connect() {
      return { query, release() {} };
    },
    async end() {},
  };
}

test('Phase 1 Identity — all 25 APIs (AX-001..AX-025) + health/metrics', async () => {
  const pool = createFakePlatformPool();
  const emailAdapter = createMemoryEmailAdapter();
  const adminUserIdHolder = { id: '' };

  const config = loadConfig(
    buildTestEnv({
      ARGON2_MEMORY_COST: '4096',
      ARGON2_TIME_COST: '1',
    }),
    { loadDotenv: false },
  );
  const container = buildContainer({
    config,
    pool,
    cache: null,
    jobProducer: null,
    emailAdapter,
  });
  const app = createApp(container);
  const srv = await startTestServer(app);

  async function req(method, path, { body, token, apiKey } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    if (apiKey) headers['x-api-key'] = apiKey;
    const res = await fetch(`${srv.baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, headers: res.headers, body: json };
  }

  try {
    // Health & Metrics
    const live = await req('GET', '/health/live');
    assert.equal(live.status, 200);
    assert.equal(live.body.data.status, 'alive');

    const ready = await req('GET', '/api/v1/health/ready');
    assert.equal(ready.status, 200);
    assert.equal(ready.body.data.status, 'ready');

    const metrics = await req('GET', '/api/v1/metrics');
    assert.equal(metrics.status, 200);
    assert.ok(String(metrics.body).includes('axiom_http_requests_total'));

    // Reject _documentation_pending placeholder strictly
    const badPlaceholder = await req('POST', '/api/v1/auth/register', {
      body: { _documentation_pending: 'nope' },
    });
    assert.equal(badPlaceholder.status, 400);

    // AX-001 Register Alice
    const reg = await req('POST', '/api/v1/auth/register', {
      body: { email: 'alice@example.com', password: 'StrongPassword1' },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.data.user.password_hash, undefined);
    const aliceRefresh1 = reg.body.data.tokens.refresh_token;
    assert.ok(reg.body.data.tokens.access_token);
    adminUserIdHolder.id = reg.body.data.user.id;

    // Duplicate register -> 409
    const dupReg = await req('POST', '/api/v1/auth/register', {
      body: { email: 'ALICE@example.com', password: 'StrongPassword1' },
    });
    assert.equal(dupReg.status, 409);

    // AX-002 Login
    const login = await req('POST', '/api/v1/auth/login', {
      body: { email: 'alice@example.com', password: 'StrongPassword1' },
    });
    assert.equal(login.status, 200);
    const aliceLoginRefresh = login.body.data.tokens.refresh_token;

    // AX-003 Refresh token rotation + reuse detection
    const ref1 = await req('POST', '/api/v1/auth/refresh', {
      body: { refresh_token: aliceRefresh1 },
    });
    assert.equal(ref1.status, 200);
    const aliceRefresh2 = ref1.body.data.tokens.refresh_token;
    assert.notEqual(aliceRefresh2, aliceRefresh1);

    // Replay old refresh token -> TOKEN_REUSED & revokes all sessions
    const reuse = await req('POST', '/api/v1/auth/refresh', {
      body: { refresh_token: aliceRefresh1 },
    });
    assert.equal(reuse.status, 401);
    assert.equal(reuse.body.error.code, 'TOKEN_REUSED');

    // Old other session also revoked!
    const afterReuse = await req('POST', '/api/v1/auth/refresh', {
      body: { refresh_token: aliceLoginRefresh },
    });
    assert.equal(afterReuse.status, 401);

    // Login again for remaining flow
    const login2 = await req('POST', '/api/v1/auth/login', {
      body: { email: 'alice@example.com', password: 'StrongPassword1' },
    });
    const tokenA = login2.body.data.tokens.access_token;

    // AX-006 /auth/me
    const me = await req('GET', '/api/v1/auth/me', { token: tokenA });
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, 'alice@example.com');

    // AX-007 & AX-008 Email verification
    const evReq = await req('POST', '/api/v1/auth/email-verification', { token: tokenA });
    assert.equal(evReq.status, 201);
    const verifyMsg = emailAdapter.sent.find((m) => m.type === 'email_verification');
    assert.ok(verifyMsg?.payload?.token);
    const evConfirm = await req('POST', '/api/v1/auth/email-verification/confirm', {
      body: { token: verifyMsg.payload.token },
    });
    assert.equal(evConfirm.status, 200);
    assert.equal(evConfirm.body.data.verified, true);

    // AX-009 & AX-010 Password reset (generic response + single-use via fingerprint)
    const prReq = await req('POST', '/api/v1/auth/password-reset', {
      body: { email: 'alice@example.com' },
    });
    assert.equal(prReq.status, 201);
    const prUnknown = await req('POST', '/api/v1/auth/password-reset', {
      body: { email: 'nobody@example.com' },
    });
    assert.equal(prUnknown.status, 201);
    assert.equal(prUnknown.body.data.message, prReq.body.data.message);

    const resetMsg = emailAdapter.sent.find((m) => m.type === 'password_reset');
    const prConfirm = await req('POST', '/api/v1/auth/password-reset/confirm', {
      body: { token: resetMsg.payload.token, new_password: 'NewStrongPassword2' },
    });
    assert.equal(prConfirm.status, 200);
    assert.equal(prConfirm.body.data.reset, true);

    // Reusing password reset token must fail!
    const prReuse = await req('POST', '/api/v1/auth/password-reset/confirm', {
      body: { token: resetMsg.payload.token, new_password: 'AnotherPassword3' },
    });
    assert.equal(prReuse.status, 401);

    // Log back in with new password
    const login3 = await req('POST', '/api/v1/auth/login', {
      body: { email: 'alice@example.com', password: 'NewStrongPassword2' },
    });
    assert.equal(login3.status, 200);
    const aliceJwt = login3.body.data.tokens.access_token;

    // AX-012 Create tenant (never exposes schema_name)
    const tenantRes = await req('POST', '/api/v1/tenants', {
      token: aliceJwt,
      body: { business_name: 'Acme Commerce', slug: 'acme-commerce' },
    });
    assert.equal(tenantRes.status, 201);
    assert.equal(tenantRes.body.data.tenant.schema_name, undefined);
    assert.equal(tenantRes.body.data.tenant.status, 'active');
    const tenantId = tenantRes.body.data.tenant.id;

    // AX-011 List tenants
    const listTenants = await req('GET', '/api/v1/tenants', { token: aliceJwt });
    assert.equal(listTenants.status, 200);
    assert.equal(listTenants.body.data.length, 1);

    // AX-013 Get tenant
    const getTenant = await req('GET', `/api/v1/tenants/${tenantId}`, { token: aliceJwt });
    assert.equal(getTenant.status, 200);

    // AX-014 Update tenant
    const patchTenant = await req('PATCH', `/api/v1/tenants/${tenantId}`, {
      token: aliceJwt,
      body: { business_name: 'Acme Global Commerce' },
    });
    assert.equal(patchTenant.status, 200);
    assert.equal(patchTenant.body.data.business_name, 'Acme Global Commerce');

    // Register Bob (outsider — must NOT access Alice's tenant!)
    const bobReg = await req('POST', '/api/v1/auth/register', {
      body: { email: 'bob@example.com', password: 'BobPassword123' },
    });
    const bobJwt = bobReg.body.data.tokens.access_token;
    const crossTenant = await req('GET', `/api/v1/tenants/${tenantId}`, { token: bobJwt });
    assert.equal(crossTenant.status, 403);

    // AX-020 Create role + AX-019 List roles + AX-021 Assign permissions
    const roleCreate = await req('POST', `/api/v1/tenants/${tenantId}/roles`, {
      token: aliceJwt,
      body: { name: 'Store Operator' },
    });
    assert.equal(roleCreate.status, 201);
    const roleId = roleCreate.body.data.id;

    const assignPerms = await req(
      'PATCH',
      `/api/v1/tenants/${tenantId}/roles/${roleId}/permissions`,
      {
        token: aliceJwt,
        body: { permission_codes: ['tenants.read', 'orders.read'] },
      },
    );
    assert.equal(assignPerms.status, 200);
    assert.deepEqual(assignPerms.body.data.permissions, ['orders.read', 'tenants.read']);

    const listRoles = await req('GET', `/api/v1/tenants/${tenantId}/roles`, { token: aliceJwt });
    assert.equal(listRoles.status, 200);
    assert.equal(listRoles.body.data.length, 1);

    // AX-017 Invite Bob + AX-018 Accept invitation
    const inviteRes = await req('POST', `/api/v1/tenants/${tenantId}/invitations`, {
      token: aliceJwt,
      body: { email: 'bob@example.com', role_id: roleId },
    });
    assert.equal(inviteRes.status, 201);
    const invMsg = emailAdapter.sent.find((m) => m.type === 'tenant_invitation');

    // Wrong user cannot accept Bob's invitation
    const wrongAccept = await req('POST', '/api/v1/invitations/accept', {
      token: aliceJwt,
      body: { token: invMsg.payload.token },
    });
    assert.equal(wrongAccept.status, 403);

    // Bob accepts -> succeeds and deletes token (single-use)
    const bobAccept = await req('POST', '/api/v1/invitations/accept', {
      token: bobJwt,
      body: { token: invMsg.payload.token },
    });
    assert.equal(bobAccept.status, 200);
    const bobMembershipId = bobAccept.body.data.membership.id;

    const replayAccept = await req('POST', '/api/v1/invitations/accept', {
      token: bobJwt,
      body: { token: invMsg.payload.token },
    });
    assert.equal(replayAccept.status, 401);

    // AX-015 List memberships & AX-016 Update membership
    const members = await req('GET', `/api/v1/tenants/${tenantId}/memberships`, {
      token: aliceJwt,
    });
    assert.equal(members.status, 200);
    assert.equal(members.body.data.length, 2);

    const updMember = await req(
      'PATCH',
      `/api/v1/tenants/${tenantId}/memberships/${bobMembershipId}`,
      {
        token: aliceJwt,
        body: { status: 'suspended' },
      },
    );
    assert.equal(updMember.status, 200);
    assert.equal(updMember.body.data.status, 'suspended');

    // Suspended Bob loses tenant access immediately!
    const suspendedAccess = await req('GET', `/api/v1/tenants/${tenantId}`, { token: bobJwt });
    assert.equal(suspendedAccess.status, 403);

    // AX-023 Create API key (reject client key_hash strictly!)
    const badKeyReq = await req('POST', `/api/v1/tenants/${tenantId}/api-keys`, {
      token: aliceJwt,
      body: { scopes: ['tenants.read'], key_hash: 'client-supplied-hash' },
    });
    assert.equal(badKeyReq.status, 400);

    const keyCreate = await req('POST', `/api/v1/tenants/${tenantId}/api-keys`, {
      token: aliceJwt,
      body: { scopes: ['tenants.read'] },
    });
    assert.equal(keyCreate.status, 201);
    assert.ok(keyCreate.body.data.api_key.startsWith('axm_test_'));
    assert.equal(keyCreate.body.data.key_hash, undefined);
    const rawKey = keyCreate.body.data.api_key;
    const keyId = keyCreate.body.data.id;

    // API key can read its own tenant
    const keyRead = await req('GET', `/api/v1/tenants/${tenantId}`, { apiKey: rawKey });
    assert.equal(keyRead.status, 200);

    // API key cannot perform ungranted scope
    const keyDenied = await req('PATCH', `/api/v1/tenants/${tenantId}`, {
      apiKey: rawKey,
      body: { business_name: 'Hacked' },
    });
    assert.equal(keyDenied.status, 403);

    // AX-022 List API keys (never exposes hash)
    const keysList = await req('GET', `/api/v1/tenants/${tenantId}/api-keys`, { token: aliceJwt });
    assert.equal(keysList.status, 200);
    assert.equal(keysList.body.data[0].key_hash, undefined);

    // AX-024 Revoke API key -> revoked key rejected
    const keyRevoke = await req('POST', `/api/v1/tenants/${tenantId}/api-keys/${keyId}/revoke`, {
      token: aliceJwt,
    });
    assert.equal(keyRevoke.status, 200);
    assert.equal(keyRevoke.body.data.active, false);

    const revokedRead = await req('GET', `/api/v1/tenants/${tenantId}`, { apiKey: rawKey });
    assert.equal(revokedRead.status, 401);

    // AX-025 Non-platform-admin denied
    const adminDenied = await req('PATCH', `/api/v1/admin/tenants/${tenantId}/status`, {
      token: aliceJwt,
      body: { status: 'suspended' },
    });
    assert.equal(adminDenied.status, 403);

    // AX-004 Logout & AX-005 Logout-all
    const logout = await req('POST', '/api/v1/auth/logout', { token: aliceJwt, body: {} });
    assert.equal(logout.status, 200);

    const logoutAll = await req('POST', '/api/v1/auth/logout-all', { token: bobJwt });
    assert.equal(logoutAll.status, 200);

    // Also verify AX-025 succeeds when user IS in PLATFORM_ADMIN_USER_IDS
    const adminContainer = buildContainer({
      config: loadConfig(buildTestEnv({ PLATFORM_ADMIN_USER_IDS: adminUserIdHolder.id }), {
        loadDotenv: false,
      }),
      pool,
      cache: null,
      jobProducer: null,
      emailAdapter,
    });
    const adminSrv = await startTestServer(createApp(adminContainer));
    try {
      const res = await fetch(`${adminSrv.baseUrl}/api/v1/admin/tenants/${tenantId}/status`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${aliceJwt}`,
        },
        body: JSON.stringify({ status: 'suspended' }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.data.status, 'suspended');
    } finally {
      await adminSrv.close();
    }
  } finally {
    await srv.close();
    await container.close();
  }
});

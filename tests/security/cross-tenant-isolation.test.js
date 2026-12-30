import test from 'node:test';
import assert from 'node:assert/strict';
import { createResolveTenantMiddleware } from '../../apps/api/src/middleware/resolve-tenant.middleware.js';
import { deriveTenantSchemaName } from '../../packages/database/src/index.js';

test('resolveTenant ignores malicious X-Tenant-ID and validates UUID strictly', async () => {
  const middleware = createResolveTenantMiddleware({
    pool: {
      async query() {
        throw new Error('DB must never be queried for invalid tenant identifier');
      },
    },
  });

  const req = {
    auth: { type: 'jwt', userId: '11111111-1111-4111-8111-111111111111', isPlatformAdmin: false },
    params: {},
    headers: { 'x-tenant-id': 'tenant_a; DROP TABLE platform.users;--' },
  };
  let capturedErr = null;
  await middleware(req, {}, (err) => {
    capturedErr = err;
  });
  assert.ok(capturedErr);
  assert.equal(capturedErr.statusCode, 400);
});

test('resolveTenant blocks API key from accessing a foreign tenant', async () => {
  const tenantA = '11111111-1111-4111-8111-111111111111';
  const tenantB = '22222222-2222-4222-8222-222222222222';
  const middleware = createResolveTenantMiddleware({
    pool: {
      async query() {
        return {
          rows: [
            {
              id: tenantB,
              slug: 'biz-b',
              schema_name: deriveTenantSchemaName('biz-b', tenantB),
              business_name: 'Biz B',
              status: 'active',
            },
          ],
        };
      },
    },
  });

  const req = {
    auth: {
      type: 'api_key',
      apiKeyTenantId: tenantA,
      scopes: ['tenants.read'],
      isPlatformAdmin: false,
    },
    params: { tenantId: tenantB },
    headers: {},
  };
  let capturedErr = null;
  await middleware(req, {}, (err) => {
    capturedErr = err;
  });
  assert.ok(capturedErr);
  assert.equal(capturedErr.statusCode, 403);
});

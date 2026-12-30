import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  MIGRATIONS_DIR,
  assertValidTenantSchemaName,
  deriveTenantSchemaName,
  quoteIdent,
} from '../src/index.js';

test('deriveTenantSchemaName produces safe deterministic schema identifiers', () => {
  const name = deriveTenantSchemaName('Acme Corp!!', '12345678-1111-4111-8111-111111111111');
  assert.equal(name, 'tenant_acme_corp_12345678');
  assert.equal(assertValidTenantSchemaName(name), name);
});

test('SQL injection attempts in schema identifiers are rejected', () => {
  const malicious = [
    'public',
    'platform',
    'tenant_ok; DROP TABLE platform.users;--',
    'tenant_"quoted"',
    'tenant_UPPER',
    'tenant_a',
    '../etc/passwd',
  ];
  for (const s of malicious) {
    assert.throws(() => assertValidTenantSchemaName(s));
  }
  assert.throws(() => quoteIdent('foo;bar'));
  assert.equal(quoteIdent('tenant_acme_12345678'), '"tenant_acme_12345678"');
});

test('Module 01 platform migration contains all 9 handbook tables', async () => {
  const sql = await readFile(
    join(MIGRATIONS_DIR, 'platform', '0001_init_platform_identity.sql'),
    'utf8',
  );
  const expectedTables = [
    'platform.tenants',
    'platform.users',
    'platform.memberships',
    'platform.roles',
    'platform.permissions',
    'platform.role_permissions',
    'platform.sessions',
    'platform.api_keys',
    'platform.invitations',
  ];
  for (const table of expectedTables) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `Missing table ${table}`);
  }
});

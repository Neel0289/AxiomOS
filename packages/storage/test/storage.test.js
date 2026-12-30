import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildTenantObjectKey, createLocalStorageAdapter } from '../src/index.js';

test('buildTenantObjectKey isolates tenant prefix and strips traversal', () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const key = buildTenantObjectKey(tenantId, 'invoices', '../../secret/inv-1.pdf');
  assert.equal(key, `tenants/${tenantId}/invoices/inv-1.pdf`);
  assert.throws(() => buildTenantObjectKey('bad-id', 'invoices', 'a.pdf'));
});

test('local storage adapter rejects path escape and supports roundtrip', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'axiom-storage-'));
  try {
    const adapter = createLocalStorageAdapter({ baseDir: dir });
    const key = buildTenantObjectKey('11111111-1111-4111-8111-111111111111', 'docs', 'hello.txt');
    const saved = await adapter.putObject({ key, body: Buffer.from('axiom-ok') });
    assert.equal(saved.size, 8);
    assert.equal(saved.sha256.length, 64);

    const readBack = await adapter.getObject({ key });
    assert.equal(readBack.toString('utf8'), 'axiom-ok');

    const head = await adapter.headObject({ key });
    assert.equal(head.size, 8);

    await assert.rejects(() => adapter.putObject({ key: '../escape.txt', body: 'no' }));
    await adapter.deleteObject({ key });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

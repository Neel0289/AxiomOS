import { createHash } from 'node:crypto';
import { mkdir, writeFile, readFile, unlink, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

/**
 * Build a safe, tenant-isolated object storage key preventing path traversal.
 * @param {string} tenantId
 * @param {string} category
 * @param {string} filename
 * @returns {string}
 */
export function buildTenantObjectKey(tenantId, category, filename) {
  if (!/^[0-9a-f-]{36}$/i.test(tenantId)) {
    throw new Error('Invalid tenantId for storage key');
  }
  const safeCat =
    String(category)
      .replace(/[^a-z0-9_-]/gi, '')
      .toLowerCase() || 'misc';
  const safeName = String(filename)
    .replaceAll('\\', '/')
    .split('/')
    .pop()
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safeName || safeName === '.' || safeName === '..') {
    throw new Error('Invalid filename for storage key');
  }
  return `tenants/${tenantId}/${safeCat}/${safeName}`;
}

/**
 * Local filesystem adapter implementing the S3-compatible storage contract for dev/test.
 * @param {{ baseDir: string }} opts
 */
export function createLocalStorageAdapter({ baseDir }) {
  const root = resolve(baseDir);

  function resolveSafePath(objectKey) {
    if (!objectKey || objectKey.includes('..') || objectKey.startsWith('/')) {
      throw new Error('Unsafe storage object key');
    }
    const target = resolve(root, objectKey);
    if (!target.startsWith(`${root}${sep}`)) {
      throw new Error('Storage path escape rejected');
    }
    return target;
  }

  return {
    driver: 'local',
    async putObject({ key, body }) {
      const target = resolveSafePath(key);
      await mkdir(join(target, '..'), { recursive: true });
      const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body);
      await writeFile(target, buffer);
      const sha256 = createHash('sha256').update(buffer).digest('hex');
      return { key, size: buffer.length, sha256 };
    },
    async getObject({ key }) {
      const target = resolveSafePath(key);
      return readFile(target);
    },
    async headObject({ key }) {
      const target = resolveSafePath(key);
      const info = await stat(target);
      return { key, size: info.size };
    },
    async deleteObject({ key }) {
      const target = resolveSafePath(key);
      await unlink(target);
    },
  };
}

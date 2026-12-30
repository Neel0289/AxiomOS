import { buildTenantCacheKey } from '@axiom/cache';

/**
 * Tenant-scoped cache-aside helper for Catalog reads using O(1) versioned keys.
 * Redis is strictly a read optimization; PostgreSQL remains authoritative.
 * On any Redis failure, reads fall through safely to PostgreSQL.
 */
export function createCatalogCache(cache, { ttlSeconds = 60 } = {}) {
  const versionKey = (tenantId) =>
    buildTenantCacheKey(cache.keyPrefix, tenantId, 'catalog', 'version');

  async function getVersion(tenantId) {
    if (!cache?.getJson) return '1';
    const v = await cache.getJson(versionKey(tenantId));
    return v && (typeof v === 'number' || typeof v === 'string') ? String(v) : '1';
  }

  return {
    async get(tenantId, resourceKey) {
      if (!cache?.getJson) return null;
      const version = await getVersion(tenantId);
      const key = buildTenantCacheKey(
        cache.keyPrefix,
        tenantId,
        'catalog',
        `v${version}:${resourceKey}`,
      );
      return cache.getJson(key);
    },

    async set(tenantId, resourceKey, value) {
      if (!cache?.setJson) return;
      const version = await getVersion(tenantId);
      const key = buildTenantCacheKey(
        cache.keyPrefix,
        tenantId,
        'catalog',
        `v${version}:${resourceKey}`,
      );
      await cache.setJson(key, value, ttlSeconds);
    },

    /**
     * Bump tenant catalog cache version in O(1) after DB commit to invalidate all cached catalog views.
     */
    async invalidateTenant(tenantId) {
      if (!cache?.setJson) return;
      const current = Number(await getVersion(tenantId)) || 1;
      await cache.setJson(versionKey(tenantId), current + 1, 86400);
    },
  };
}

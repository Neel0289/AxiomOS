import Redis from 'ioredis';

/**
 * Build a strictly tenant-scoped cache key so tenants never share cached records.
 * @param {string} prefix
 * @param {string} tenantId
 * @param {string} namespace
 * @param {string} key
 * @returns {string}
 */
export function buildTenantCacheKey(prefix, tenantId, namespace, key) {
  if (!tenantId || !namespace || !key) {
    throw new Error('tenantId, namespace, and key are required for tenant cache keys');
  }
  return `${prefix}tenant:${tenantId}:${namespace}:${key}`;
}

/**
 * Create a Redis cache client configured for graceful degradation.
 * @param {{ url: string, keyPrefix?: string, defaultTtlSeconds?: number, logger?: { warn: Function, error: Function } }} opts
 */
export function createCacheClient({
  url,
  keyPrefix = 'axiom:cache:',
  defaultTtlSeconds = 300,
  logger,
}) {
  const client = new Redis(url, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: true,
    connectTimeout: 3000,
    retryStrategy(times) {
      if (times > 5) return null;
      return Math.min(times * 200, 1000);
    },
  });

  client.on('error', (err) => {
    logger?.warn?.({ err: err.message }, 'Redis cache connection error');
  });

  return {
    raw: client,
    keyPrefix,
    defaultTtlSeconds,
    async connect() {
      if (client.status === 'wait') {
        await client.connect();
      }
    },
    async getJson(key) {
      try {
        const val = await client.get(`${keyPrefix}${key}`);
        return val ? JSON.parse(val) : null;
      } catch (err) {
        logger?.warn?.(
          { err: err instanceof Error ? err.message : String(err) },
          'Cache GET failed; bypassing',
        );
        return null;
      }
    },
    async setJson(key, value, ttlSeconds = defaultTtlSeconds) {
      try {
        await client.set(`${keyPrefix}${key}`, JSON.stringify(value), 'EX', ttlSeconds);
      } catch (err) {
        logger?.warn?.(
          { err: err instanceof Error ? err.message : String(err) },
          'Cache SET failed; continuing',
        );
      }
    },
    async del(key) {
      try {
        await client.del(`${keyPrefix}${key}`);
      } catch (err) {
        logger?.warn?.(
          { err: err instanceof Error ? err.message : String(err) },
          'Cache DEL failed; continuing',
        );
      }
    },
    async health() {
      const start = Date.now();
      try {
        if (client.status === 'wait') await client.connect();
        const pong = await client.ping();
        return { ok: pong === 'PONG', latencyMs: Date.now() - start };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Date.now() - start,
          error: err instanceof Error ? err.message : 'Redis cache unavailable',
        };
      }
    },
    async close() {
      if (client.status !== 'end') {
        await client.quit().catch(() => client.disconnect());
      }
    },
  };
}

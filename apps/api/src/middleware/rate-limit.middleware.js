import { ErrorCodes, errorEnvelope } from '@axiom/contracts';

/**
 * Distributed Redis-backed rate limiter with bounded in-memory fallback when Redis is down
 * and fail-open is enabled (DEC-010).
 * @param {{ cache?: ReturnType<typeof import('@axiom/cache').createCacheClient> | null, windowMs: number, maxRequests: number, keyPrefix: string, failOpen?: boolean }} opts
 */
export function createRateLimiter({ cache, windowMs, maxRequests, keyPrefix, failOpen = true }) {
  const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
  /** @type {Map<string, { count: number, resetAt: number }>} */
  const memoryBuckets = new Map();

  function checkMemory(key) {
    const now = Date.now();
    const existing = memoryBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      memoryBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return { count: 1, resetAt: now + windowMs };
    }
    existing.count += 1;
    return existing;
  }

  return async function rateLimitMiddleware(req, res, next) {
    const callerKey = req.auth?.userId || req.ip || 'unknown';
    const fullKey = `${keyPrefix}:${callerKey}`;

    try {
      let count;
      let retryAfterSec = windowSec;

      if (cache?.raw && cache.raw.status === 'ready') {
        const redisKey = `${cache.keyPrefix}rl:${fullKey}`;
        count = await cache.raw.incr(redisKey);
        if (count === 1) {
          await cache.raw.expire(redisKey, windowSec);
        } else {
          const ttl = await cache.raw.ttl(redisKey);
          if (ttl > 0) retryAfterSec = ttl;
        }
      } else {
        const bucket = checkMemory(fullKey);
        count = bucket.count;
        retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - Date.now()) / 1000));
      }

      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - count)));

      if (count > maxRequests) {
        res.setHeader('Retry-After', String(retryAfterSec));
        return res
          .status(429)
          .json(
            errorEnvelope(
              { code: ErrorCodes.RATE_LIMITED, message: 'Too many requests; please retry later' },
              req.requestId,
            ),
          );
      }
      return next();
    } catch {
      if (failOpen) {
        return next();
      }
      return res
        .status(503)
        .json(
          errorEnvelope(
            { code: ErrorCodes.SERVICE_UNAVAILABLE, message: 'Rate limiter unavailable' },
            req.requestId,
          ),
        );
    }
  };
}

import { Router } from 'express';
import { ErrorCodes, errorEnvelope, okEnvelope } from '@axiom/contracts';
import { safeEqual } from '@axiom/security';

/**
 * Operational health & metrics routes (AX-151, AX-152, AX-153 foundation).
 * Liveness MUST NOT check database or Redis.
 */
export function createHealthRouter({ config, metrics, checkDependencies }) {
  const router = Router();

  router.get('/health/live', (req, res) => {
    res.status(200).json(
      okEnvelope(
        {
          status: 'alive',
          service: config.APP_NAME,
          uptime_seconds: Math.round(process.uptime()),
        },
        req.requestId,
      ),
    );
  });

  router.get('/health/ready', async (req, res) => {
    const checks = await checkDependencies();
    const dbOk = checks.database?.ok === true;
    // PostgreSQL is authoritative; Redis is degraded-safe in dev unless required later.
    const status = dbOk ? 'ready' : 'unavailable';
    const statusCode = dbOk ? 200 : 503;
    res.status(statusCode).json(
      okEnvelope(
        {
          status,
          checks: {
            database: {
              ok: checks.database?.ok ?? false,
              latency_ms: checks.database?.latencyMs ?? null,
            },
            redis_cache: {
              ok: checks.redisCache?.ok ?? false,
              latency_ms: checks.redisCache?.latencyMs ?? null,
            },
            redis_queue: {
              ok: checks.redisQueue?.ok ?? false,
              latency_ms: checks.redisQueue?.latencyMs ?? null,
            },
          },
        },
        req.requestId,
      ),
    );
  });

  router.get('/metrics', async (req, res) => {
    if (!config.METRICS_ENABLED) {
      return res
        .status(404)
        .json(
          errorEnvelope({ code: ErrorCodes.NOT_FOUND, message: 'Metrics disabled' }, req.requestId),
        );
    }
    if (config.METRICS_BEARER_TOKEN) {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token || !safeEqual(token, config.METRICS_BEARER_TOKEN)) {
        return res
          .status(401)
          .json(
            errorEnvelope(
              { code: ErrorCodes.UNAUTHENTICATED, message: 'Metrics authorization required' },
              req.requestId,
            ),
          );
      }
    }
    res.setHeader('Content-Type', metrics.contentType);
    return res.status(200).send(await metrics.renderMetrics());
  });

  return router;
}

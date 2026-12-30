import { resolveRequestId } from '@axiom/observability';

/**
 * Attaches correlation ID, request timing, structured Pino request logging, and Prometheus HTTP metrics.
 * @param {{ logger: import('pino').Logger, metrics: ReturnType<typeof import('@axiom/observability').createMetricsRegistry> }} deps
 */
export function createRequestContextMiddleware({ logger, metrics }) {
  return function requestContextMiddleware(req, res, next) {
    const requestId = resolveRequestId(req.headers['x-request-id']);
    const startNs = process.hrtime.bigint();

    req.requestId = requestId;
    req.log = logger.child({ request_id: requestId });
    res.setHeader('X-Request-ID', requestId);

    res.on('finish', () => {
      const durationSec = Number(process.hrtime.bigint() - startNs) / 1e9;
      const route = req.route?.path
        ? `${req.baseUrl || ''}${req.route.path}`
        : req.path || 'unknown';
      const statusCode = String(res.statusCode);

      metrics.httpRequestsTotal.inc({ method: req.method, route, status_code: statusCode });
      metrics.httpRequestDurationSeconds.observe(
        { method: req.method, route, status_code: statusCode },
        durationSec,
      );

      if (req.path !== '/health/live' && req.path !== '/api/v1/health/live') {
        req.log.info(
          {
            method: req.method,
            path: req.originalUrl,
            status_code: res.statusCode,
            duration_ms: Math.round(durationSec * 100000) / 100,
            user_id: req.auth?.userId ?? undefined,
            tenant_id: req.tenant?.id ?? undefined,
          },
          'HTTP request completed',
        );
      }
    });

    next();
  };
}

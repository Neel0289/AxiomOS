import pino from 'pino';
import client from 'prom-client';
import { randomUUID } from 'node:crypto';

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  '*.password',
  '*.password_hash',
  '*.current_password',
  '*.new_password',
  '*.refresh_token',
  '*.access_token',
  '*.token',
  '*.api_key',
  '*.raw_key',
  '*.secret',
  '*.key_hash',
  'password',
  'refresh_token',
  'access_token',
  'api_key',
];

/**
 * Create a structured Pino logger with sensitive-field redaction.
 * @param {{ serviceName: string, level?: string, pretty?: boolean }} options
 */
export function createLogger({ serviceName, level = 'info', pretty = false }) {
  return pino({
    level,
    base: { service: serviceName },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    ...(pretty
      ? {
          formatters: {
            level(label) {
              return { level: label };
            },
          },
        }
      : {
          formatters: {
            level(label) {
              return { level: label };
            },
          },
        }),
  });
}

/**
 * Create a Prometheus metrics registry with default Node.js metrics plus Axiom HTTP/DB/Auth metrics.
 * @param {{ prefix?: string }} [options]
 */
export function createMetricsRegistry({ prefix = 'axiom_' } = {}) {
  const register = new client.Registry();
  client.collectDefaultMetrics({ register, prefix });

  const httpRequestsTotal = new client.Counter({
    name: `${prefix}http_requests_total`,
    help: 'Total HTTP requests processed',
    labelNames: ['method', 'route', 'status_code'],
    registers: [register],
  });

  const httpRequestDurationSeconds = new client.Histogram({
    name: `${prefix}http_request_duration_seconds`,
    help: 'HTTP request latency in seconds',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [register],
  });

  const authEventsTotal = new client.Counter({
    name: `${prefix}auth_events_total`,
    help: 'Authentication lifecycle events',
    labelNames: ['event', 'outcome'],
    registers: [register],
  });

  const dbQueryDurationSeconds = new client.Histogram({
    name: `${prefix}db_query_duration_seconds`,
    help: 'PostgreSQL query latency in seconds',
    labelNames: ['operation', 'outcome'],
    buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [register],
  });

  return {
    register,
    httpRequestsTotal,
    httpRequestDurationSeconds,
    authEventsTotal,
    dbQueryDurationSeconds,
    async renderMetrics() {
      return register.metrics();
    },
    contentType: register.contentType,
  };
}

/**
 * Extract or generate a safe correlation/request ID.
 * @param {string | string[] | undefined} headerValue
 * @returns {string}
 */
export function resolveRequestId(headerValue) {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof raw === 'string' && /^[a-zA-Z0-9._-]{8,128}$/.test(raw.trim())) {
    return raw.trim();
  }
  return randomUUID();
}

/**
 * Minimal OpenTelemetry initialization stub (activated when OTEL_ENABLED=true and SDK packages are installed).
 * Telemetry failures never abort business startup or operations.
 * @param {{ enabled: boolean, serviceName: string, exporterEndpoint: string, logger: import('pino').Logger }} options
 */
export async function initTracing({ enabled, serviceName, exporterEndpoint, logger }) {
  if (!enabled) {
    logger.debug({ serviceName }, 'OpenTelemetry tracing disabled');
    return { shutdown: async () => {} };
  }
  try {
    const sdkMod = await import('@opentelemetry/sdk-node');
    const exporterMod = await import('@opentelemetry/exporter-trace-otlp-http');
    const autoMod = await import('@opentelemetry/auto-instrumentations-node');
    const traceExporter = new exporterMod.OTLPTraceExporter({
      url: `${exporterEndpoint.replace(/\/$/, '')}/v1/traces`,
    });
    const sdk = new sdkMod.NodeSDK({
      serviceName,
      traceExporter,
      instrumentations: [autoMod.getNodeAutoInstrumentations()],
    });
    sdk.start();
    logger.info({ serviceName, exporterEndpoint }, 'OpenTelemetry tracing initialized');
    return {
      shutdown: async () => {
        await sdk.shutdown();
      },
    };
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'OpenTelemetry SDK packages unavailable; continuing without tracing',
    );
    return { shutdown: async () => {} };
  }
}

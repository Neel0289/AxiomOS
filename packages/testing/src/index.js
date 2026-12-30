import { randomUUID } from 'node:crypto';

/**
 * Default isolated test configuration matching @axiom/config schema.
 * Never points to a production database or uses production secrets.
 * @param {Record<string, string>} [overrides]
 */
export function buildTestEnv(overrides = {}) {
  return {
    NODE_ENV: 'test',
    APP_NAME: 'axiom-os-test',
    API_PORT: '3001',
    API_HOST: '127.0.0.1',
    API_BASE_URL: 'http://127.0.0.1:3001',
    TRUST_PROXY: 'false',
    CORS_ORIGINS: 'http://127.0.0.1:3001',
    REQUEST_TIMEOUT_MS: '5000',
    BODY_LIMIT: '1mb',
    DATABASE_URL:
      process.env.TEST_DATABASE_URL ||
      'postgres://axiom:axiom_dev_password@127.0.0.1:5432/axiom_os_test',
    DATABASE_POOL_MIN: '0',
    DATABASE_POOL_MAX: '5',
    DATABASE_SSL: 'false',
    REDIS_CACHE_URL: 'redis://127.0.0.1:6379/1',
    REDIS_QUEUE_URL: 'redis://127.0.0.1:6380/1',
    JWT_ACCESS_SECRET: 'test-access-secret-minimum-32-characters-long-0001',
    JWT_REFRESH_SECRET: 'test-refresh-secret-minimum-32-characters-long-0002',
    JWT_ACTION_SECRET: 'test-action-secret-minimum-32-characters-long-0003',
    JWT_ISSUER: 'axiom-os-test',
    JWT_AUDIENCE: 'axiom-os-api-test',
    JWT_ACCESS_TTL_SECONDS: '900',
    JWT_REFRESH_TTL_SECONDS: '3600',
    PLATFORM_ADMIN_USER_IDS: '',
    API_KEY_PREFIX: 'axm_test_',
    RATE_LIMIT_MAX_REQUESTS: '1000',
    RATE_LIMIT_AUTH_MAX_REQUESTS: '100',
    RATE_LIMIT_FAIL_OPEN: 'true',
    EMAIL_PROVIDER: 'memory',
    STORAGE_DRIVER: 'local',
    LOG_LEVEL: 'silent',
    LOG_PRETTY: 'false',
    OTEL_ENABLED: 'false',
    METRICS_ENABLED: 'true',
    ...overrides,
  };
}

/**
 * Create an in-memory email capture adapter for tests.
 */
export function createMemoryEmailAdapter() {
  /** @type {Array<{ to: string, subject: string, type: string, payload: Record<string, unknown>, sentAt: string }>} */
  const sent = [];
  return {
    provider: 'memory',
    sent,
    async send(message) {
      const record = { ...message, sentAt: new Date().toISOString() };
      sent.push(record);
      return { id: randomUUID(), accepted: true };
    },
    clear() {
      sent.length = 0;
    },
  };
}

/**
 * Helper to start an Express app on an ephemeral port and run HTTP requests against it.
 * @param {import('express').Express} app
 * @returns {Promise<{ baseUrl: string, close: () => Promise<void> }>}
 */
export async function startTestServer(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind ephemeral port'));
        return;
      }
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise((res) => {
            server.close(() => res());
            server.closeAllConnections?.();
          }),
      });
    });
    server.on('error', reject);
  });
}

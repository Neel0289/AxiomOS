import dotenv from 'dotenv';
import { z } from 'zod';

const booleanFromEnv = z.union([z.boolean(), z.string()]).transform((val) => {
  if (typeof val === 'boolean') return val;
  const lower = val.trim().toLowerCase();
  return lower === 'true' || lower === '1' || lower === 'yes';
});

const csvListFromEnv = z
  .string()
  .optional()
  .default('')
  .transform((val) =>
    val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  APP_NAME: z.string().min(1).default('axiom-os'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  API_HOST: z.string().min(1).default('0.0.0.0'),
  API_BASE_URL: z.string().url().default('http://localhost:3000'),
  TRUST_PROXY: z.union([z.string(), z.number(), z.boolean()]).default('1'),
  CORS_ORIGINS: csvListFromEnv,
  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  BODY_LIMIT: z.string().min(2).default('1mb'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_POOL_MIN: z.coerce.number().int().min(0).max(100).default(2),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(200).default(10),
  DATABASE_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),
  DATABASE_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(500).default(10000),
  DATABASE_SSL: booleanFromEnv.default(false),

  REDIS_CACHE_URL: z.string().default('redis://localhost:6379'),
  REDIS_CACHE_KEY_PREFIX: z.string().default('axiom:cache:'),
  REDIS_CACHE_DEFAULT_TTL_SECONDS: z.coerce.number().int().min(1).default(300),

  REDIS_QUEUE_URL: z.string().default('redis://localhost:6380'),
  BULLMQ_PREFIX: z.string().default('axiom:queue'),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACTION_SECRET: z.string().min(32, 'JWT_ACTION_SECRET must be at least 32 characters'),
  JWT_ISSUER: z.string().min(1).default('axiom-os'),
  JWT_AUDIENCE: z.string().min(1).default('axiom-os-api'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().min(300).default(2592000),
  JWT_EMAIL_VERIFY_TTL_SECONDS: z.coerce.number().int().min(60).default(86400),
  JWT_PASSWORD_RESET_TTL_SECONDS: z.coerce.number().int().min(60).default(3600),

  ARGON2_MEMORY_COST: z.coerce.number().int().min(4096).default(19456),
  ARGON2_TIME_COST: z.coerce.number().int().min(1).default(2),
  ARGON2_PARALLELISM: z.coerce.number().int().min(1).default(1),

  PLATFORM_ADMIN_USER_IDS: csvListFromEnv,
  API_KEY_PREFIX: z.string().min(3).max(20).default('axm_live_'),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).default(120),
  RATE_LIMIT_AUTH_MAX_REQUESTS: z.coerce.number().int().min(1).default(20),
  RATE_LIMIT_FAIL_OPEN: booleanFromEnv.default(true),

  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(5),
  WORKER_JOB_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  WORKER_JOB_BACKOFF_MS: z.coerce.number().int().min(100).default(2000),
  SESSION_CLEANUP_CRON: z.string().min(5).default('0 * * * *'),
  CART_EXPIRY_TTL_SECONDS: z.coerce.number().int().min(60).default(86400),
  CART_EXPIRY_CRON: z.string().min(5).default('*/30 * * * *'),
  RESERVATION_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
  RESERVATION_EXPIRY_CRON: z.string().min(5).default('*/5 * * * *'),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(500).default(5000),

  EMAIL_PROVIDER: z.enum(['console', 'memory', 'smtp', 'disabled']).default('console'),
  EMAIL_FROM: z.string().default('noreply@example.com'),

  PAYMENT_PROVIDER: z.enum(['sandbox', 'razorpay', 'stripe']).default('sandbox'),
  PAYMENT_WEBHOOK_SECRET: z.string().default('sandbox-webhook-secret-change-in-production'),
  IDEMPOTENCY_TTL_SECONDS: z.coerce.number().int().min(300).default(86400),

  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().optional().default(''),
  S3_ACCESS_KEY_ID: z.string().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
  S3_FORCE_PATH_STYLE: booleanFromEnv.default(true),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_PRETTY: booleanFromEnv.default(false),
  OTEL_ENABLED: booleanFromEnv.default(false),
  OTEL_SERVICE_NAME: z.string().default('axiom-os-api'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().default('http://localhost:4318'),
  METRICS_ENABLED: booleanFromEnv.default(true),
  METRICS_BEARER_TOKEN: z.string().optional().default(''),

  FEATURE_OUTBOX_PUBLISHER: booleanFromEnv.default(true),
  FEATURE_EMAIL_DISPATCH: booleanFromEnv.default(true),
  FEATURE_TENANT_AUTO_PROVISION: booleanFromEnv.default(true),
});

/**
 * Load environment variables from .env (if present) and validate strictly with Zod.
 * @param {Record<string, string | undefined>} [rawEnv]
 * @param {{ loadDotenv?: boolean, dotenvPath?: string }} [options]
 */
export function loadConfig(rawEnv, options = {}) {
  const { loadDotenv = rawEnv === undefined, dotenvPath } = options;
  if (loadDotenv) {
    dotenv.config(dotenvPath ? { path: dotenvPath } : undefined);
  }
  const source = rawEnv ?? process.env;
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  if (data.NODE_ENV === 'production') {
    const weakSecrets = [
      data.JWT_ACCESS_SECRET,
      data.JWT_REFRESH_SECRET,
      data.JWT_ACTION_SECRET,
    ].some((s) => s.includes('change-me'));
    if (weakSecrets) {
      throw new Error('Production environment cannot use placeholder JWT secrets');
    }
    if (
      data.JWT_ACCESS_SECRET === data.JWT_REFRESH_SECRET ||
      data.JWT_ACCESS_SECRET === data.JWT_ACTION_SECRET
    ) {
      throw new Error('Production JWT secrets must be distinct');
    }
  }

  return Object.freeze(data);
}

export { envSchema };

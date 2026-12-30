import { loadConfig } from '@axiom/config';
import { createLogger } from '@axiom/observability';
import { createPool, runPlatformMigrations } from '@axiom/database';

const config = loadConfig();
const logger = createLogger({ serviceName: 'axiom-os-migrate-platform', level: config.LOG_LEVEL });
const pool = createPool(config);

try {
  const result = await runPlatformMigrations(pool, { logger });
  logger.info(result, 'Platform migrations finished');
} finally {
  await pool.end();
}

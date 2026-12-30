import { loadConfig } from '@axiom/config';
import { createLogger } from '@axiom/observability';
import { createPool } from '@axiom/database';
import { ProvisionalPermissions } from '@axiom/contracts';

const config = loadConfig();
if (config.NODE_ENV === 'production') {
  throw new Error('Development seeds must never be executed in production');
}

const logger = createLogger({ serviceName: 'axiom-os-seed-dev', level: config.LOG_LEVEL });
const pool = createPool(config);

try {
  // Dev-only provisional permission codes (NOT approved production grants — DEC-001)
  for (const code of Object.values(ProvisionalPermissions)) {
    await pool.query(
      `INSERT INTO platform.permissions (code, description)
       VALUES ($1, $2)
       ON CONFLICT (code) DO NOTHING`,
      [code, `Provisional dev permission for ${code} (DEC-001)`],
    );
  }
  logger.info(
    { count: Object.keys(ProvisionalPermissions).length },
    'Seeded provisional dev permissions',
  );
} finally {
  await pool.end();
}

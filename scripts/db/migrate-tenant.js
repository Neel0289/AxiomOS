import { loadConfig } from '@axiom/config';
import { createLogger } from '@axiom/observability';
import { createPool, runTenantMigrations } from '@axiom/database';

const schemaArg = process.argv[2];
const config = loadConfig();
const logger = createLogger({ serviceName: 'axiom-os-migrate-tenant', level: config.LOG_LEVEL });
const pool = createPool(config);

try {
  if (schemaArg && schemaArg !== '--all') {
    const result = await runTenantMigrations(pool, schemaArg, { logger });
    logger.info(result, 'Tenant schema migrations finished');
  } else {
    const res = await pool.query(
      "SELECT id, schema_name FROM platform.tenants WHERE status IN ('provisioning', 'active') ORDER BY created_at ASC",
    );
    const results = [];
    for (const row of res.rows) {
      results.push(await runTenantMigrations(pool, row.schema_name, { logger }));
    }
    logger.info({ tenantCount: results.length }, 'All active tenant migrations finished');
  }
} finally {
  await pool.end();
}

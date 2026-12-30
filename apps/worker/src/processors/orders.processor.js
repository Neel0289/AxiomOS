import { withTenantTransaction } from '@axiom/database';

/**
 * Process J04 — mark expired active carts across active tenant schemas.
 * Never touches stock reservations (cart expiration != inventory reservation expiry).
 */
export function createOrdersProcessor({ pool, logger }) {
  return async function processOrdersJob(job) {
    if (job.name !== 'orders.carts.expire') {
      logger.warn({ job_name: job.name }, 'Unhandled orders job name');
      return { skipped: true };
    }

    const tenantsRes = await pool.query(
      "SELECT id, schema_name FROM platform.tenants WHERE status = 'active'",
    );
    let totalExpired = 0;

    for (const tenant of tenantsRes.rows) {
      try {
        const count = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
          const tableRes = await client.query(
            `SELECT to_regclass(format('%I.carts', current_schema())) AS tbl`,
          );
          if (!tableRes.rows[0]?.tbl) return 0;
          const upd = await client.query(
            `UPDATE carts
             SET status = 'expired'
             WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= now()`,
          );
          return upd.rowCount || 0;
        });
        totalExpired += count;
      } catch (err) {
        logger.error(
          { tenant_id: tenant.id, err: err instanceof Error ? err.message : String(err) },
          'Failed to expire carts for tenant',
        );
      }
    }

    logger.info({ total_expired: totalExpired }, 'Cart expiration sweep completed');
    return { expired_carts: totalExpired };
  };
}

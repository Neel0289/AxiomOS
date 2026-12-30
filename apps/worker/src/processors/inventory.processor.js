import { withTenantTransaction } from '@axiom/database';

/**
 * Process J05 — expire overdue active stock reservations atomically across active tenants,
 * keeping `inventory_items.reserved` and `stock_reservations` strictly consistent.
 */
export function createInventoryProcessor({ pool, logger }) {
  return async function processInventoryJob(job) {
    if (job.name !== 'inventory.reservations.expire') {
      logger.warn({ job_name: job.name }, 'Unhandled inventory job name');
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
            `SELECT to_regclass(format('%I.stock_reservations', current_schema())) AS tbl`,
          );
          if (!tableRes.rows[0]?.tbl) return 0;

          const expiredRes = await client.query(
            `SELECT id, inventory_item_id, quantity
             FROM stock_reservations
             WHERE status = 'active' AND expires_at <= now()
             ORDER BY inventory_item_id ASC, id ASC
             FOR UPDATE`,
          );
          for (const row of expiredRes.rows) {
            await client.query(`UPDATE stock_reservations SET status = 'expired' WHERE id = $1`, [
              row.id,
            ]);
            await client.query(
              `UPDATE inventory_items
               SET reserved = GREATEST(0, reserved - $2),
                   version = version + 1
               WHERE id = $1`,
              [row.inventory_item_id, row.quantity],
            );
          }
          return expiredRes.rowCount || 0;
        });
        totalExpired += count;
      } catch (err) {
        logger.error(
          { tenant_id: tenant.id, err: err instanceof Error ? err.message : String(err) },
          'Failed to expire reservations for tenant',
        );
      }
    }

    logger.info({ total_expired: totalExpired }, 'Stock reservation expiry sweep completed');
    return { expired_reservations: totalExpired };
  };
}

import { withTenantTransaction } from '@axiom/database';
import { JobNames, createEventEnvelope } from '@axiom/messaging';

/**
 * Execute an asynchronous consumer handler with transactional inbox deduplication (J08 / J26).
 * Duplicates already recorded as 'processed' or currently 'processing' are safely ignored.
 */
export async function processWithInboxDedupe({
  pool,
  tenantSchema,
  source,
  eventId,
  eventType,
  payload,
  handler,
}) {
  return withTenantTransaction(pool, tenantSchema, async (client) => {
    const claimed = await client.query(
      `INSERT INTO inbox_events (source, event_id, event_type, status, payload)
       VALUES ($1, $2, $3, 'processing', $4::jsonb)
       ON CONFLICT (source, event_id) DO NOTHING
       RETURNING id`,
      [source, eventId, eventType, JSON.stringify(payload ?? {})],
    );
    if (claimed.rowCount === 0) {
      return { deduplicated: true, processed: false };
    }
    const inboxId = claimed.rows[0].id;
    const result = await handler(client, payload);
    await client.query(
      `UPDATE inbox_events SET status = 'processed', processed_at = now() WHERE id = $1`,
      [inboxId],
    );
    return { deduplicated: false, processed: true, result };
  });
}

/**
 * Process J07 — poll unpublished tenant outbox events using SKIP LOCKED and publish envelopes safely.
 * Telemetry or transient publish failures leave rows unpublished with incremented attempt counts.
 */
export function createOperationsProcessor({ pool, logger, publishEvent }) {
  const publish =
    publishEvent ??
    (async (envelope) => {
      logger.info(
        {
          event_type: envelope.event_type,
          aggregate_type: envelope.aggregate_type,
          tenant_id: envelope.tenant_id,
        },
        'Outbox event published (default structured sink)',
      );
    });

  return async function processOperationsJob(job) {
    if (job.name !== JobNames.OUTBOX_POLL) {
      logger.warn({ job_name: job.name }, 'Unhandled operations job name');
      return { skipped: true };
    }

    const tenantsRes = await pool.query(
      "SELECT id, schema_name FROM platform.tenants WHERE status = 'active'",
    );
    let totalPublished = 0;
    let totalFailed = 0;

    for (const tenant of tenantsRes.rows) {
      try {
        const outcome = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
          const tableRes = await client.query(
            `SELECT to_regclass(format('%I.outbox_events', current_schema())) AS tbl`,
          );
          if (!tableRes.rows[0]?.tbl) return { published: 0, failed: 0 };

          const pending = await client.query(
            `SELECT id, aggregate_type, aggregate_id, event_type, payload, attempts
             FROM outbox_events
             WHERE published_at IS NULL AND attempts < 10
             ORDER BY created_at ASC
             LIMIT 50
             FOR UPDATE SKIP LOCKED`,
          );
          let published = 0;
          let failed = 0;
          for (const row of pending.rows) {
            try {
              const envelope = createEventEnvelope({
                eventType: row.event_type,
                aggregateType: row.aggregate_type,
                aggregateId: row.aggregate_id,
                tenantId: tenant.id,
                payload: row.payload ?? {},
              });
              await publish(envelope);
              await client.query(`UPDATE outbox_events SET published_at = now() WHERE id = $1`, [
                row.id,
              ]);
              published += 1;
            } catch (err) {
              failed += 1;
              await client.query(
                `UPDATE outbox_events SET attempts = attempts + 1, last_error = $2 WHERE id = $1`,
                [row.id, err instanceof Error ? err.message.slice(0, 500) : String(err)],
              );
            }
          }
          return { published, failed };
        });
        totalPublished += outcome.published;
        totalFailed += outcome.failed;
      } catch (err) {
        logger.error(
          { tenant_id: tenant.id, err: err instanceof Error ? err.message : String(err) },
          'Outbox poll failed for tenant',
        );
      }
    }

    return { published: totalPublished, failed: totalFailed };
  };
}

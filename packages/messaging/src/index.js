import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';

export const QueueNames = Object.freeze({
  IDENTITY: 'identity-tasks',
  ORDERS: 'orders-tasks',
  INVENTORY: 'inventory-tasks',
  NOTIFICATIONS: 'notifications',
  OUTBOX: 'outbox-publisher',
  MAINTENANCE: 'maintenance',
});

export const JobNames = Object.freeze({
  SEND_EMAIL_VERIFICATION: 'identity.email_verification.send',
  SEND_PASSWORD_RESET: 'identity.password_reset.send',
  SEND_INVITATION_EMAIL: 'identity.invitation.send',
  PROVISION_TENANT_SCHEMA: 'identity.tenant.provision',
  CLEANUP_EXPIRED_SESSIONS: 'identity.sessions.cleanup',
  CLEANUP_EXPIRED_CARTS: 'orders.carts.expire',
  EXPIRE_STOCK_RESERVATIONS: 'inventory.reservations.expire',
  OUTBOX_POLL: 'operations.outbox.poll',
});

/**
 * Create a dedicated Redis connection for BullMQ (maxRetriesPerRequest must be null).
 * @param {string} url
 */
export function createQueueConnection(url) {
  return new Redis(url, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: true,
    retryStrategy(times) {
      if (times > 5) return null;
      return Math.min(times * 250, 2000);
    },
  });
}

/**
 * Build a versioned domain event envelope carrying tenant and correlation context.
 * @param {{ eventType: string, aggregateType: string, aggregateId: string, tenantId?: string | null, correlationId?: string, payload: Record<string, unknown> }} params
 */
export function createEventEnvelope({
  eventType,
  aggregateType,
  aggregateId,
  tenantId = null,
  correlationId = randomUUID(),
  payload,
}) {
  return {
    id: randomUUID(),
    event_type: eventType,
    aggregate_type: aggregateType,
    aggregate_id: aggregateId,
    tenant_id: tenantId,
    correlation_id: correlationId,
    version: 1,
    occurred_at: new Date().toISOString(),
    payload,
  };
}

/**
 * Create a BullMQ queue producer bundle for safe, retryable background work.
 * @param {{ url: string, prefix?: string, defaultAttempts?: number, defaultBackoffMs?: number, logger?: { warn: Function } }} opts
 */
export function createJobProducer({
  url,
  prefix = 'axiom:queue',
  defaultAttempts = 5,
  defaultBackoffMs = 2000,
  logger,
}) {
  const connection = createQueueConnection(url);
  connection.on('error', (err) => {
    logger?.warn?.({ err: err.message }, 'Redis queue connection error');
  });

  /** @type {Map<string, Queue>} */
  const queues = new Map();

  function getQueue(name) {
    if (!queues.has(name)) {
      queues.set(
        name,
        new Queue(name, {
          connection,
          prefix,
          defaultJobOptions: {
            attempts: defaultAttempts,
            backoff: { type: 'exponential', delay: defaultBackoffMs },
            removeOnComplete: { count: 1000 },
            removeOnFail: { count: 5000 },
          },
        }),
      );
    }
    return queues.get(name);
  }

  return {
    connection,
    getQueue,
    /**
     * Enqueue a job safely. Never fails a committed DB transaction if Redis is temporarily down.
     */
    async enqueue(queueName, jobName, data, opts = {}) {
      try {
        const queue = getQueue(queueName);
        return await queue.add(jobName, data, opts);
      } catch (err) {
        logger?.warn?.(
          { queueName, jobName, err: err instanceof Error ? err.message : String(err) },
          'Failed to enqueue background job; operation remains persisted in PostgreSQL',
        );
        return null;
      }
    },
    async health() {
      const start = Date.now();
      try {
        if (connection.status === 'wait') await connection.connect();
        const pong = await connection.ping();
        return { ok: pong === 'PONG', latencyMs: Date.now() - start };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Date.now() - start,
          error: err instanceof Error ? err.message : 'Redis queue unavailable',
        };
      }
    },
    async close() {
      for (const q of queues.values()) {
        await q.close().catch(() => {});
      }
      if (connection.status !== 'end') {
        await connection.quit().catch(() => connection.disconnect());
      }
    },
  };
}

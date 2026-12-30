import { Worker } from 'bullmq';
import { loadConfig } from '@axiom/config';
import { createPool } from '@axiom/database';
import { createQueueConnection, QueueNames } from '@axiom/messaging';
import { createLogger } from '@axiom/observability';
import { createIdentityProcessor } from './processors/identity.processor.js';
import { createOrdersProcessor } from './processors/orders.processor.js';
import { createInventoryProcessor } from './processors/inventory.processor.js';
import { createOperationsProcessor } from './processors/operations.processor.js';

const config = loadConfig();
const logger = createLogger({ serviceName: 'axiom-os-worker', level: config.LOG_LEVEL });
const pool = createPool(config);
const connection = createQueueConnection(config.REDIS_QUEUE_URL);

const identityWorker = new Worker(QueueNames.IDENTITY, createIdentityProcessor({ pool, logger }), {
  connection,
  prefix: config.BULLMQ_PREFIX,
  concurrency: config.WORKER_CONCURRENCY,
});

const ordersWorker = new Worker(QueueNames.ORDERS, createOrdersProcessor({ pool, logger }), {
  connection,
  prefix: config.BULLMQ_PREFIX,
  concurrency: Math.max(1, Math.min(config.WORKER_CONCURRENCY, 3)),
});

const inventoryWorker = new Worker(
  QueueNames.INVENTORY,
  createInventoryProcessor({ pool, logger }),
  {
    connection,
    prefix: config.BULLMQ_PREFIX,
    concurrency: Math.max(1, Math.min(config.WORKER_CONCURRENCY, 3)),
  },
);

const outboxWorker = new Worker(QueueNames.OUTBOX, createOperationsProcessor({ pool, logger }), {
  connection,
  prefix: config.BULLMQ_PREFIX,
  concurrency: Math.max(1, Math.min(config.WORKER_CONCURRENCY, 2)),
});

for (const w of [identityWorker, ordersWorker, inventoryWorker, outboxWorker]) {
  w.on('failed', (job, err) => {
    logger.error({ job_id: job?.id, job_name: job?.name, err: err.message }, 'Worker job failed');
  });
  w.on('completed', (job) => {
    logger.debug({ job_id: job.id, job_name: job.name }, 'Worker job completed');
  });
}

async function shutdown(signal) {
  logger.info({ signal }, 'Worker graceful shutdown initiated');
  await Promise.all([
    identityWorker.close(),
    ordersWorker.close(),
    inventoryWorker.close(),
    outboxWorker.close(),
  ]);
  await connection.quit().catch(() => connection.disconnect());
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

logger.info(
  { queue: QueueNames.IDENTITY, concurrency: config.WORKER_CONCURRENCY },
  'Axiom OS worker started',
);

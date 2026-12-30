import { JobNames, QueueNames } from '@axiom/messaging';

/**
 * Register J04 (expired cart sweep) as an idempotent BullMQ recurring job scheduler.
 */
export async function registerCartExpirySchedule({ jobProducer, cronPattern, logger }) {
  const queue = jobProducer.getQueue(QueueNames.ORDERS);
  await queue.upsertJobScheduler(
    'orders-cart-expiry-scheduler',
    { pattern: cronPattern },
    {
      name: JobNames.CLEANUP_EXPIRED_CARTS,
      data: { scheduledBy: 'axiom-os-scheduler' },
      opts: {
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 500 },
      },
    },
  );
  logger.info(
    { cronPattern, job: JobNames.CLEANUP_EXPIRED_CARTS },
    'Registered cart expiry schedule',
  );
}

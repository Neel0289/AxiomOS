import { JobNames, QueueNames } from '@axiom/messaging';

/**
 * Register J05 (stock reservation expiry sweep) as an idempotent BullMQ recurring job scheduler.
 */
export async function registerReservationExpirySchedule({ jobProducer, cronPattern, logger }) {
  const queue = jobProducer.getQueue(QueueNames.INVENTORY);
  await queue.upsertJobScheduler(
    'inventory-reservation-expiry-scheduler',
    { pattern: cronPattern },
    {
      name: JobNames.EXPIRE_STOCK_RESERVATIONS,
      data: { scheduledBy: 'axiom-os-scheduler' },
      opts: {
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 500 },
      },
    },
  );
  logger.info(
    { cronPattern, job: JobNames.EXPIRE_STOCK_RESERVATIONS },
    'Registered reservation expiry schedule',
  );
}

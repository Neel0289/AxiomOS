import { JobNames, QueueNames } from '@axiom/messaging';

/**
 * Register J03 (expired/revoked session cleanup) as an idempotent BullMQ job scheduler.
 */
export async function registerSessionCleanupSchedule({ jobProducer, cronPattern, logger }) {
  const queue = jobProducer.getQueue(QueueNames.IDENTITY);
  await queue.upsertJobScheduler(
    'identity-session-cleanup-scheduler',
    { pattern: cronPattern },
    {
      name: JobNames.CLEANUP_EXPIRED_SESSIONS,
      data: { scheduledBy: 'axiom-os-scheduler' },
      opts: {
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 500 },
      },
    },
  );
  logger.info(
    { cronPattern, job: JobNames.CLEANUP_EXPIRED_SESSIONS },
    'Registered session cleanup schedule',
  );
}

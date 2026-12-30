import { JobNames, QueueNames } from '@axiom/messaging';

/**
 * Registers repeatable BullMQ job for J07 outbox polling across active tenants.
 */
export async function registerOutboxPollSchedule({
  jobProducer,
  cronPattern = '*/1 * * * *',
  logger,
}) {
  const queue = jobProducer.getQueue(QueueNames.OUTBOX);
  try {
    await queue.upsertJobScheduler(
      'operations-outbox-poll',
      { pattern: cronPattern },
      { name: JobNames.OUTBOX_POLL, data: {} },
    );
    logger.info({ cron: cronPattern }, 'Registered outbox poll schedule (J07)');
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Unable to register outbox poll schedule (Redis unavailable)',
    );
  }
}

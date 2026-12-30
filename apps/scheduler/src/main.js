import { loadConfig } from '@axiom/config';
import { createJobProducer } from '@axiom/messaging';
import { createLogger } from '@axiom/observability';
import { registerSessionCleanupSchedule } from './schedules/session-cleanup.schedule.js';

const config = loadConfig();
const logger = createLogger({ serviceName: 'axiom-os-scheduler', level: config.LOG_LEVEL });
const jobProducer = createJobProducer({
  url: config.REDIS_QUEUE_URL,
  prefix: config.BULLMQ_PREFIX,
  logger,
});

await registerSessionCleanupSchedule({
  jobProducer,
  cronPattern: config.SESSION_CLEANUP_CRON,
  logger,
});

async function shutdown(signal) {
  logger.info({ signal }, 'Scheduler shutting down');
  await jobProducer.close();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

logger.info('Axiom OS scheduler active');

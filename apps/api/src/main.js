import http from 'node:http';
import { createApp } from './app.js';
import { buildContainer } from './bootstrap/index.js';

const container = buildContainer();
await container.init();

const app = createApp(container);
const server = http.createServer(app);
server.requestTimeout = container.config.REQUEST_TIMEOUT_MS;
server.headersTimeout = container.config.REQUEST_TIMEOUT_MS + 1000;

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  container.logger.info({ signal }, 'Graceful shutdown initiated');

  const forceTimer = setTimeout(() => {
    container.logger.error('Graceful shutdown timed out; exiting forcefully');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  server.close(async () => {
    await container.close();
    container.logger.info('Shutdown complete');
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

server.listen(container.config.API_PORT, container.config.API_HOST, () => {
  container.logger.info(
    {
      host: container.config.API_HOST,
      port: container.config.API_PORT,
      env: container.config.NODE_ENV,
    },
    'Axiom OS API listening',
  );
});

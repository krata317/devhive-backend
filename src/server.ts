import { buildApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { startBoss, stopBoss } from './jobs/boss.js';
import { ensureSources } from './modules/external/service.js';

const main = async (): Promise<void> => {
  const app = await buildApp();

  await startBoss({ runScheduler: false });

  await ensureSources().catch((error: unknown) => {
    logger.warn({ err: error }, 'could not seed external sources');
  });

  await app.listen({ port: env.API_PORT, host: env.API_HOST });
  logger.info(
    {
      port: env.API_PORT,
      host: env.API_HOST,
      site: env.SITE_URL,
      docs: env.docsEnabled ? `http://localhost:${env.API_PORT}/docs` : 'disabled',
    },
    'API listening',
  );

  if (env.isProduction && !env.trustProxy) {
    logger.warn(
      'TRUST_PROXY is disabled. If the API runs behind a reverse proxy, every request will ' +
        'appear to come from the proxy address and rate limits will apply to all users at once. ' +
        'Set TRUST_PROXY=true once the proxy is in place.',
    );
  }
  if (env.isProduction && env.SITE_URL.includes('localhost')) {
    logger.warn(
      'SITE_URL still points at localhost. Links in emails and shared posts will be wrong.',
    );
  }

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'shutting down API');
    try {
      await app.close();
      await stopBoss();
      await prisma.$disconnect();
    } catch (error) {
      logger.error({ err: error }, 'error during shutdown');
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
};

main().catch((error: unknown) => {
  logger.fatal({ err: error }, 'API failed to start');
  process.exit(1);
});

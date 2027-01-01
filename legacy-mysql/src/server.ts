import { app } from './app.js';
import { env } from './config/env.js';
import { startActivationExpiryJob } from './jobs/activationExpiryJob.js';
import { startLoginEventsPurgeJob } from './jobs/loginEventsPurgeJob.js';
import { logger } from './utils/logger.js';

app.listen(env.port, () => {
  logger.info(`KLE Result Analysis API running on port ${env.port} (${env.nodeEnv})`);
  if (env.nodeEnv !== 'test') {
    startActivationExpiryJob();
    startLoginEventsPurgeJob();
  }
});

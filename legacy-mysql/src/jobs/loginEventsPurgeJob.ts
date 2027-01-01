import { env } from '../config/env.js';
import { loginEventsRepository } from '../modules/loginEvents/repository.js';
import { logger } from '../utils/logger.js';

export async function runLoginEventsPurgeOnce(): Promise<number> {
  return loginEventsRepository.purgeOlderThanDays(env.security.loginEventRetentionDays);
}

export function startLoginEventsPurgeJob(): NodeJS.Timeout {
  const timer = setInterval(() => {
    void runLoginEventsPurgeOnce().catch((err: unknown) => {
      logger.error({ err }, 'loginEventsPurgeJob failed');
    });
  }, 24 * 60 * 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

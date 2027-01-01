import { createClientFactory, type ClientFactory } from './clients.ts';
import type { EmailDriverImpl } from './email.ts';
import {
  assertValidRuntimeConfig,
  loadConfig,
  type EdgeConfig,
} from './env.ts';
import { createSafeLogger, type SafeLogger } from './log.ts';
import { handleCorsPreflight, isOriginAllowed } from './cors.ts';
import {
  handleUnexpectedError,
  jsonError,
  withTimeout,
} from './response.ts';
import type { SmsDriverImpl } from './sms.ts';

export interface EdgeDeps {
  config?: EdgeConfig;
  clients?: ClientFactory;
  logger?: SafeLogger;
  emailDriver?: EmailDriverImpl;
  smsDriver?: SmsDriverImpl;
  now?: () => Date;
}

export interface ResolvedEdgeDeps {
  config: EdgeConfig;
  clients: ClientFactory;
  logger: SafeLogger;
  emailDriver?: EmailDriverImpl;
  smsDriver?: SmsDriverImpl;
  now: () => Date;
}

export function resolveDeps(deps: EdgeDeps = {}): ResolvedEdgeDeps {
  const config = deps.config ?? loadConfig();
  assertValidRuntimeConfig(config);
  const clients = deps.clients ?? createClientFactory(config);
  const logger = deps.logger ?? createSafeLogger();
  return {
    config,
    clients,
    logger,
    emailDriver: deps.emailDriver,
    smsDriver: deps.smsDriver,
    now: deps.now ?? (() => new Date()),
  };
}

export function createEdgeHandler(
  fn: (req: Request, deps: ResolvedEdgeDeps) => Promise<Response>,
  options: { timeoutMs?: number } = {}
): (req: Request, injectedDeps?: EdgeDeps) => Promise<Response> {
  return async (req: Request, injectedDeps?: EdgeDeps): Promise<Response> => {
    const config = injectedDeps?.config ?? loadConfig();
    const logger = injectedDeps?.logger ?? createSafeLogger();

    const preflight = handleCorsPreflight(req, config);
    if (preflight) return preflight;

    if (!isOriginAllowed(req, config)) {
      return jsonError(req, config, 403, 'ORIGIN_NOT_ALLOWED', 'Origin is not permitted.');
    }

    try {
      const resolved = resolveDeps({ ...injectedDeps, config, logger });
      return await withTimeout(
        fn(req, resolved),
        options.timeoutMs ?? 15_000,
        'Function execution timed out.'
      );
    } catch (err) {
      return handleUnexpectedError(req, config, err, (m, d) =>
        logger.error(m, d)
      );
    }
  };
}

import { requireCronOrSuperAdmin } from '../_shared/auth.ts';
import { processDueOutboxBatch } from '../_shared/outbox.ts';
import { assertMethod, jsonOk } from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';

export const handleProcessOutbox = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    await requireCronOrSuperAdmin(req, deps.config, deps.clients);
    const admin = deps.clients.admin();

    const summary = await processDueOutboxBatch({
      config: deps.config,
      adminClient: admin,
      logger: deps.logger,
      emailDriver: deps.emailDriver,
      smsDriver: deps.smsDriver,
    });

    deps.logger.info('Processed outbox retry batch', summary);
    return jsonOk(req, deps.config, summary);
  }
);

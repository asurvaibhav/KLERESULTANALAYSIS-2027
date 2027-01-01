import { requireCronOrSuperAdmin } from '../_shared/auth.ts';
import { recordAuditLog } from '../_shared/log.ts';
import { assertMethod, EdgeAppError, jsonOk } from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';

export const handleMaintenance = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const auth = await requireCronOrSuperAdmin(req, deps.config, deps.clients);
    const admin = deps.clients.admin();

    const { data, error } = await admin.rpc<Record<string, unknown>>(
      'purge_expired_security_rows'
    );

    if (error) {
      throw new EdgeAppError(
        500,
        'MAINTENANCE_FAILED',
        'Failed to purge expired security rows.'
      );
    }

    if (auth.actor) {
      await recordAuditLog(admin, {
        actorUserId: auth.actor.userId,
        actorName: auth.actor.fullName,
        actorRole: auth.actor.roles[0] ?? 'SUPER_ADMIN',
        actionCode: 'SECURITY_MAINTENANCE',
        entityName: 'system',
        entityRecordId: 'purge_expired_security_rows',
        source: 'API',
        remarks: 'Executed purge_expired_security_rows maintenance job',
      });
    }

    deps.logger.info('Completed daily security maintenance purge', {
      result: data ?? 'ok',
    });

    return jsonOk(req, deps.config, {
      purged: data ?? true,
      ranAt: deps.now().toISOString(),
    });
  }
);

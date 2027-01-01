import { requireUser } from '../_shared/auth.ts';
import {
  extractRequestMeta,
  recordAuditLog,
  recordLoginEvent,
} from '../_shared/log.ts';
import { assertMethod, jsonOk } from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';

export const handleAuthLogout = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const meta = extractRequestMeta(req);
    const ctx = await requireUser(req, deps.clients);
    const admin = deps.clients.admin();

    await admin.auth.admin.signOut(ctx.accessToken, 'local');

    await recordLoginEvent(admin, {
      collegeId: ctx.collegeId,
      userId: ctx.userId,
      identifierAttempted: ctx.email,
      eventType: 'LOGOUT',
      method: 'PASSWORD',
      meta,
    });

    await recordAuditLog(admin, {
      actorUserId: ctx.userId,
      actorName: ctx.fullName,
      actorRole: ctx.roles[0] ?? 'FACULTY',
      actionCode: 'USER_LOGOUT',
      entityName: 'profiles',
      entityRecordId: ctx.userId,
      source: 'API',
      remarks: 'User signed out',
    });

    return jsonOk(req, deps.config, { signedOut: true });
  }
);

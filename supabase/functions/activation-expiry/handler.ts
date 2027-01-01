import { requireCronOrSuperAdmin } from '../_shared/auth.ts';
import { notifyAdmins, recordAuditLog } from '../_shared/log.ts';
import { assertMethod, jsonOk } from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';

interface ExpiredInvitedProfile {
  id: string;
  college_id: string | number | null;
  full_name: string;
  email: string;
  activation_expires_at: string;
}

export const handleActivationExpiry = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const auth = await requireCronOrSuperAdmin(req, deps.config, deps.clients);
    const admin = deps.clients.admin();
    const nowIso = deps.now().toISOString();

    const { data: expiredRows } = await admin
      .from('profiles')
      .select('id, college_id, full_name, email, activation_expires_at')
      .eq('account_status', 'invited')
      .is('activation_expiry_notified_at', null)
      .lte('activation_expires_at', nowIso)
      .limit(100);

    const rows = (expiredRows ?? []) as unknown as ExpiredInvitedProfile[];
    let notifiedCount = 0;

    for (const row of rows) {
      const { data: roleRows } = await admin
        .from('user_roles')
        .select('roles!inner(role_code)')
        .eq('user_id', row.id);
      const isCollegeAdmin = (roleRows ?? []).some(
        (r) =>
          (r as { roles?: { role_code?: string } }).roles?.role_code ===
          'COLLEGE_ADMIN'
      );

      await notifyAdmins(admin, {
        collegeId: row.college_id,
        affectedUserId: row.id,
        affectedIsCollegeAdmin: isCollegeAdmin,
        notificationType: 'activation_expired',
        severity: 'warning',
        title: `Activation window expired for ${row.full_name}`,
        description: `${row.full_name} did not complete mobile OTP activation before ${row.activation_expires_at}. Use "Resend credentials" to issue a new 72-hour window.`,
        entityType: 'profile',
        entityId: row.id,
        route: `/users?highlightUserId=${row.id}`,
        actionable: true,
      });

      await admin
        .from('profiles')
        .update({ activation_expiry_notified_at: nowIso })
        .eq('id', row.id);

      notifiedCount += 1;
    }

    if (auth.actor && notifiedCount > 0) {
      await recordAuditLog(admin, {
        actorUserId: auth.actor.userId,
        actorName: auth.actor.fullName,
        actorRole: auth.actor.roles[0] ?? 'SUPER_ADMIN',
        actionCode: 'ACTIVATION_EXPIRY_SWEEP',
        entityName: 'profiles',
        entityRecordId: String(notifiedCount),
        source: 'API',
        remarks: `Notified administrators for ${notifiedCount} expired invitation(s)`,
      });
    }

    deps.logger.info('Completed hourly activation expiry check', {
      checked: rows.length,
      notified: notifiedCount,
    });

    return jsonOk(req, deps.config, {
      checked: rows.length,
      notified: notifiedCount,
    });
  }
);

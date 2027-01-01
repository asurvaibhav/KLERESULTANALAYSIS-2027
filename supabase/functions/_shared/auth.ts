import type { ClientFactory, DbClientLike } from './clients.ts';
import { timingSafeEqualStrings } from './crypto.ts';
import type { EdgeConfig } from './env.ts';
import { EdgeAppError } from './response.ts';

export type AccountStatus = 'invited' | 'active' | 'inactive' | 'locked';

export interface CallerContext {
  userId: string;
  accessToken: string;
  collegeId: string | number | null;
  username: string;
  email: string;
  fullName: string;
  accountStatus: AccountStatus;
  roles: string[];
  permissions: string[];
  courseIds: (string | number)[];
  userClient: DbClientLike;
}

interface RawContextPayload {
  user_id?: string;
  id?: string;
  college_id?: string | number | null;
  username?: string;
  email?: string;
  full_name?: string;
  account_status?: AccountStatus;
  roles?: string[];
  permissions?: string[];
  course_ids?: (string | number)[];
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.get('authorization') ?? '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim() ?? '';
  return token.length > 0 ? token : null;
}

export async function requireUser(
  req: Request,
  clients: ClientFactory
): Promise<CallerContext> {
  const token = extractBearerToken(req);
  if (!token) {
    throw new EdgeAppError(401, 'UNAUTHORIZED', 'Authentication token is required.');
  }

  const userClient = clients.user(`Bearer ${token}`);
  const adminClient = clients.admin();

  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    throw new EdgeAppError(401, 'UNAUTHORIZED', 'Invalid or expired session token.');
  }

  const { data: ctxData, error: ctxErr } = await userClient.rpc<RawContextPayload>(
    'get_my_context'
  );
  if (ctxErr || !ctxData) {
    throw new EdgeAppError(
      403,
      'CONTEXT_UNAVAILABLE',
      'Unable to resolve authenticated user context.'
    );
  }

  const accountStatus: AccountStatus = ctxData.account_status ?? 'inactive';

  return {
    userId: userData.user.id,
    accessToken: token,
    collegeId: ctxData.college_id ?? null,
    username: ctxData.username ?? '',
    email: ctxData.email ?? userData.user.email ?? '',
    fullName: ctxData.full_name ?? 'User',
    accountStatus,
    roles: Array.isArray(ctxData.roles) ? ctxData.roles : [],
    permissions: Array.isArray(ctxData.permissions) ? ctxData.permissions : [],
    courseIds: Array.isArray(ctxData.course_ids) ? ctxData.course_ids : [],
    userClient,
  };
}

export function requireActive(ctx: CallerContext): void {
  if (ctx.accountStatus === 'invited') {
    throw new EdgeAppError(
      403,
      'ACTIVATION_REQUIRED',
      'Account requires activation before accessing this resource.'
    );
  }
  if (ctx.accountStatus !== 'active') {
    throw new EdgeAppError(
      403,
      'ACCOUNT_INACTIVE',
      'Account is inactive or locked.'
    );
  }
}

export async function requirePermission(
  ctx: CallerContext,
  permissionCode: string
): Promise<void> {
  requireActive(ctx);
  if (ctx.roles.includes('SUPER_ADMIN')) return;

  const { data: allowed, error } = await ctx.userClient.rpc<boolean>(
    'has_permission',
    { p_permission: permissionCode }
  );

  if (error || allowed !== true) {
    throw new EdgeAppError(
      403,
      'FORBIDDEN',
      `Permission ${permissionCode} is required for this action.`
    );
  }
}

/**
 * Allows either scheduled cron invocations authenticated with SECRET/CRON key
 * or an authenticated active Super Admin.
 */
export async function requireCronOrSuperAdmin(
  req: Request,
  config: EdgeConfig,
  clients: ClientFactory
): Promise<{ mode: 'CRON' | 'ADMIN'; actor: CallerContext | null }> {
  const cronHeader = req.headers.get('x-cron-secret')?.trim() ?? '';
  const bearer = extractBearerToken(req) ?? '';
  const secretMatches =
    (config.cronSecret.length > 0 &&
      (timingSafeEqualStrings(cronHeader, config.cronSecret) ||
        timingSafeEqualStrings(bearer, config.cronSecret))) ||
    (config.secretKey.length > 0 &&
      (timingSafeEqualStrings(cronHeader, config.secretKey) ||
        timingSafeEqualStrings(bearer, config.secretKey)));

  if (secretMatches) {
    return { mode: 'CRON', actor: null };
  }

  const ctx = await requireUser(req, clients);
  requireActive(ctx);
  if (!ctx.roles.includes('SUPER_ADMIN')) {
    throw new EdgeAppError(403, 'FORBIDDEN', 'Super Admin or scheduler authorization required.');
  }
  return { mode: 'ADMIN', actor: ctx };
}

import type { SupabaseClient } from '@supabase/supabase-js';
import { getAppEnv } from '@/src/config/env';
import { combinePermissionsForRoles } from '@/src/lib/permissions';
import {
  getMissingSupabaseEnv,
  getSingleSupabaseClient,
  getSupabaseConfig,
  getSupabaseConnectionStatus,
  mapPostgresError,
  setSupabaseConnectionStatus,
  subscribeSupabaseConnectionStatus,
  verifySupabaseConnection,
  type SupabaseConnectionStatus,
} from '@/src/lib/supabase';
import { useUiStore } from '@/src/store/uiStore';
import type {
  AccountStatus,
  AuthUser,
  PermissionCode,
  RoleCode,
  UserDataScope,
} from '@/src/types';

export {
  getMissingSupabaseEnv,
  getSingleSupabaseClient,
  getSupabaseConfig,
  getSupabaseConnectionStatus,
  mapPostgresError,
  setSupabaseConnectionStatus,
  subscribeSupabaseConnectionStatus,
  verifySupabaseConnection,
};
export type { SupabaseConnectionStatus };

export interface EdgeEnvelope<T> {
  success: boolean;
  data: T;
  error?: {
    code?: string;
    message?: string;
    fields?: Record<string, string>;
  };
}

export interface EdgeInvocationError extends Error {
  status?: number;
  code?: string;
  retryAfterSeconds?: number;
  attemptsRemaining?: number;
  isUnreachable?: boolean;
}

export const EDGE_FUNCTION_NAMES = [
  'activate-complete',
  'activate-request-otp',
  'activate-verify-otp',
  'activation-expiry',
  'admin-create-user',
  'admin-user-action',
  'auth-change-password',
  'auth-login',
  'auth-logout',
  'bootstrap-super-admin',
  'communications-status',
  'forgot-password-request',
  'forgot-password-reset',
  'forgot-password-verify',
  'maintenance',
  'process-outbox',
  'public-config',
  'retry-delivery',
  'send-test-message',
] as const;

export type EdgeFunctionName = (typeof EDGE_FUNCTION_NAMES)[number];

export function getBrowserOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'unknown';
}

export function formatEdgeUnreachableMessage(functionName: string): string {
  return `Server function ${functionName} is not reachable. An administrator must deploy the Edge Functions and allow this address: ${getBrowserOrigin()}`;
}

const VALID_ROLES = new Set<RoleCode>([
  'SUPER_ADMIN',
  'COLLEGE_ADMIN',
  'ACADEMIC_COORDINATOR',
  'SUBJECT_INCHARGE',
  'FACULTY',
]);

// Bidirectional mapping between Supabase UUIDs and frontend numeric IDs
const uuidToNumericId = new Map<string, number>();
const numericIdToUuid = new Map<number, string>();

export function getSupabaseUrl(): string {
  return getAppEnv().supabaseUrl;
}

export function getSupabaseAnonKey(): string {
  return getAppEnv().supabasePublicKey;
}

export function isSupabaseConfigured(): boolean {
  const env = getAppEnv();
  return Boolean(env.supabaseUrl && env.supabasePublicKey);
}

export function getEdgeFunctionsBaseUrl(): string {
  return getAppEnv().edgeFunctionsUrl;
}

export function getRestApiBaseUrl(): string {
  return getAppEnv().restApiUrl;
}

export function getSupabaseClient(): SupabaseClient {
  return getSingleSupabaseClient();
}

export function hashUuidToPositiveInt(raw: string): number {
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 2_000_000_000) + 100_000;
}

export function coerceNumericId(idOrUuid: number | string | null | undefined): number {
  if (typeof idOrUuid === 'number' && Number.isFinite(idOrUuid)) {
    return idOrUuid;
  }
  if (typeof idOrUuid === 'string') {
    const trimmed = idOrUuid.trim();
    if (!trimmed) return 0;
    if (/^\d+$/.test(trimmed)) {
      return Number(trimmed);
    }
    return registerUuidMapping(trimmed);
  }
  return 0;
}

export function registerUuidMapping(uuid: string): number {
  const clean = uuid.trim();
  if (!clean) return 0;
  if (/^\d+$/.test(clean)) return Number(clean);

  const existing = uuidToNumericId.get(clean);
  if (existing !== undefined) return existing;

  let candidate = hashUuidToPositiveInt(clean);
  while (numericIdToUuid.has(candidate) && numericIdToUuid.get(candidate) !== clean) {
    candidate += 1;
  }
  uuidToNumericId.set(clean, candidate);
  numericIdToUuid.set(candidate, clean);
  return candidate;
}

export function getUuidForNumericId(id: number | null | undefined): string | null {
  if (id === null || id === undefined || !Number.isFinite(id)) return null;
  return numericIdToUuid.get(id) ?? null;
}

export function toRemoteId(idOrUuid: number | string | null | undefined): string | null {
  if (idOrUuid === null || idOrUuid === undefined || idOrUuid === '') return null;
  if (typeof idOrUuid === 'string') {
    const trimmed = idOrUuid.trim();
    return trimmed || null;
  }
  if (!Number.isFinite(idOrUuid) || idOrUuid <= 0) return null;
  return numericIdToUuid.get(idOrUuid) ?? null;
}

export function resolveRemoteUserId(
  idOrUuid: number | string,
  userHint?: Pick<AuthUser, 'id' | 'authId'> | null
): string | null {
  if (typeof idOrUuid === 'string') {
    const trimmed = idOrUuid.trim();
    return trimmed || null;
  }
  if (userHint?.authId && userHint.id === idOrUuid) {
    return userHint.authId;
  }
  const mapped = getUuidForNumericId(idOrUuid);
  if (mapped) return mapped;
  return Number.isFinite(idOrUuid) && idOrUuid > 0 ? String(idOrUuid) : null;
}

export function normalizeRoleList(rawRoles: unknown): RoleCode[] {
  if (!Array.isArray(rawRoles)) return [];
  return rawRoles
    .map((r) => String(r))
    .filter((r): r is RoleCode => VALID_ROLES.has(r as RoleCode));
}

export function mapSupabaseContextToAuthUser(
  raw: Record<string, unknown>,
  explicitScopes?: UserDataScope[]
): AuthUser {
  const rawUuid = String(raw.user_id ?? raw.id ?? '');
  const numericId = rawUuid ? registerUuidMapping(rawUuid) : Number(raw.numeric_id ?? 0) || 0;
  const authId = rawUuid && !/^\d+$/.test(rawUuid) ? rawUuid : undefined;

  const roles = normalizeRoleList(raw.roles);
  const effectiveRoles: RoleCode[] = roles.length > 0 ? roles : ['FACULTY'];

  const rawPerms = Array.isArray(raw.permissions)
    ? (raw.permissions.map(String) as PermissionCode[])
    : [];
  const rolePerms = combinePermissionsForRoles(effectiveRoles);
  const permissions = Array.from(new Set<PermissionCode>([...rolePerms, ...rawPerms]));

  let scopes: UserDataScope[] = explicitScopes ?? [];
  if (scopes.length === 0 && Array.isArray(raw.course_ids)) {
    const today = new Date().toISOString().slice(0, 10);
    scopes = raw.course_ids
      .map((cid, idx): UserDataScope | null => {
        const courseNum = coerceNumericId(cid as number | string);
        if (!courseNum) return null;
        return {
          id: idx + 1,
          userId: numericId,
          scopeType: 'course',
          scopeRecordId: courseNum,
          scopeLabel: `Course ${courseNum}`,
          accessLevel: 'WRITE',
          validFrom: today,
          validTo: null,
          isActive: true,
        };
      })
      .filter((s): s is UserDataScope => s !== null);
  }

  const rawStatus = String(raw.account_status ?? raw.accountStatus ?? 'active');
  const accountStatus: AccountStatus =
    rawStatus === 'invited' ||
    rawStatus === 'active' ||
    rawStatus === 'inactive' ||
    rawStatus === 'locked'
      ? rawStatus
      : 'active';

  const collegeRaw = raw.college_id ?? raw.collegeId;
  const collegeId =
    collegeRaw === null || collegeRaw === undefined || collegeRaw === ''
      ? null
      : coerceNumericId(collegeRaw as number | string);

  return {
    id: numericId,
    authId,
    collegeId,
    username: String(raw.username ?? ''),
    email: String(raw.email ?? ''),
    phone: raw.phone ? String(raw.phone) : undefined,
    fullName: String(raw.full_name ?? raw.fullName ?? 'User'),
    designation: String(raw.designation ?? ''),
    department: String(raw.department ?? ''),
    employeeCode: String(raw.employee_code ?? raw.employeeCode ?? ''),
    hasAvatar: typeof raw.has_avatar === 'boolean' ? raw.has_avatar : undefined,
    hasBanner: typeof raw.has_banner === 'boolean' ? raw.has_banner : undefined,
    avatarUpdatedAt:
      typeof raw.avatar_updated_at === 'string' ? raw.avatar_updated_at : null,
    bannerUpdatedAt:
      typeof raw.banner_updated_at === 'string' ? raw.banner_updated_at : null,
    bannerPosition:
      typeof raw.banner_position === 'string' ? raw.banner_position : undefined,
    accountStatus,
    mustChangePassword: Boolean(raw.must_change_password ?? raw.mustChangePassword ?? false),
    createdVia: 'ADMIN',
    activatedAt:
      typeof raw.activated_at === 'string' ? raw.activated_at : null,
    activationExpiresAt:
      typeof raw.activation_expires_at === 'string' ? raw.activation_expires_at : null,
    failedLoginCount:
      typeof raw.failed_login_count === 'number' ? raw.failed_login_count : 0,
    lockedUntil:
      typeof raw.locked_until === 'string' ? raw.locked_until : null,
    passwordChangedAt:
      typeof raw.password_changed_at === 'string' ? raw.password_changed_at : null,
    roles: effectiveRoles,
    effectiveRoles,
    permissions,
    scopes,
    lastLoginAt:
      typeof raw.last_login_at === 'string' ? raw.last_login_at : null,
  };
}

/**
 * Reads the active access token strictly from the Supabase Auth session.
 * No custom localStorage or sessionStorage keys are used.
 */
export async function getActiveAccessToken(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data } = await getSingleSupabaseClient().auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export async function syncSupabaseSession(
  accessToken: string,
  refreshToken: string
): Promise<void> {
  if (!isSupabaseConfigured() || !accessToken || !refreshToken) return;
  const { error } = await getSingleSupabaseClient().auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  });
  if (error) {
    throw mapPostgresError(error, 'Failed to establish authenticated session.');
  }
}

export async function clearSupabaseSession(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    await getSingleSupabaseClient().auth.signOut();
  } catch {
    // ignore signout errors
  }
}

function parseAttemptsRemaining(message: string): number | undefined {
  const match = message.match(/(\d+)\s+attempt/i);
  if (!match) return undefined;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : undefined;
}

export async function invokeEdgeFunction<T>(
  functionName: string,
  options?: {
    method?: 'GET' | 'POST';
    body?: unknown;
    accessToken?: string | null;
    requiresAuth?: boolean;
  }
): Promise<T> {
  const method = options?.method ?? (options?.body !== undefined ? 'POST' : 'GET');
  const anonKey = getSupabaseAnonKey();
  const baseUrl = getEdgeFunctionsBaseUrl().replace(/\/+$/, '');
  if (!baseUrl) {
    const err = new Error(
      `Edge function "${functionName}" is unreachable: VITE_SUPABASE_URL is not configured.`
    ) as EdgeInvocationError;
    err.status = 0;
    err.isUnreachable = true;
    throw err;
  }
  const url = `${baseUrl}/${functionName.replace(/^\/+/, '')}`;

  let token = options?.accessToken ?? null;
  if (!token && options?.requiresAuth !== false) {
    token = await getActiveAccessToken();
  }
  const bearer = token || anonKey;

  const headers: Record<string, string> = {};
  if (anonKey) {
    headers.apikey = anonKey;
  }
  if (bearer) {
    headers.Authorization = `Bearer ${bearer}`;
  }
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    const message = formatEdgeUnreachableMessage(functionName);
    useUiStore.getState().addToast({
      title: 'Server function unreachable',
      description: message,
      variant: 'error',
    });
    const err = new Error(message) as EdgeInvocationError;
    err.status = 0;
    err.code = 'EDGE_UNREACHABLE';
    err.isUnreachable = true;
    throw err;
  }

  let parsed: EdgeEnvelope<T> | null = null;
  try {
    parsed = (await response.json()) as EdgeEnvelope<T>;
  } catch {
    parsed = null;
  }

  if (!response.ok || (parsed && parsed.success === false)) {
    const isNotFound = response.status === 404;
    const message =
      parsed?.error?.message ||
      (isNotFound
        ? `Edge function "${functionName}" returned 404 (not deployed). Deploy it with: supabase functions deploy ${functionName} --no-verify-jwt`
        : `Edge function "${functionName}" failed with status ${response.status}.`);
    const err = new Error(message) as EdgeInvocationError;
    err.status = response.status;
    err.code = parsed?.error?.code ?? (isNotFound ? 'EDGE_NOT_FOUND' : undefined);
    err.isUnreachable = isNotFound;

    const retryHeader = response.headers.get('Retry-After');
    if (retryHeader) {
      const retrySec = Number(retryHeader);
      if (Number.isFinite(retrySec) && retrySec > 0) {
        err.retryAfterSeconds = retrySec;
      }
    }
    const attempts = parseAttemptsRemaining(message);
    if (attempts !== undefined) {
      err.attemptsRemaining = attempts;
    }
    throw err;
  }

  if (!parsed || parsed.data === undefined) {
    return {} as T;
  }
  return parsed.data;
}

/**
 * Helper to fetch the current user's database context from get_my_context RPC.
 * Returns null if the user has no profile row in public.profiles.
 */
export async function fetchMyContextRpc(): Promise<Record<string, unknown> | null> {
  const client = getSingleSupabaseClient();
  const { data, error } = await client.rpc('get_my_context');
  if (error) {
    throw mapPostgresError(error, 'Unable to load account context from the database.');
  }
  if (!data || typeof data !== 'object') {
    return null;
  }
  const obj = data as Record<string, unknown>;
  if (!obj.user_id && !obj.id) {
    return null;
  }
  return obj;
}

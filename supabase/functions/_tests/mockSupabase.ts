import type {
  AuthUserSummary,
  ClientFactory,
  DbClientLike,
  FilterBuilder,
  QueryResult,
} from '../_shared/clients.ts';
import type { EmailDriverImpl, SendEmailParams } from '../_shared/email.ts';
import type { EdgeConfig } from '../_shared/env.ts';
import { createSafeLogger, type SafeLogger } from '../_shared/log.ts';
import type { SmsDriverImpl, SmsMessage } from '../_shared/sms.ts';

export interface MockAuthRecord {
  id: string;
  email: string;
  password: string;
  bannedUntilMs: number | null;
  activeTokens: Set<string>;
}

export interface RateBucketState {
  count: number;
  resetAtMs: number;
}

export interface CapturedLogLine {
  level: 'info' | 'warn' | 'error';
  line: string;
}

export interface MockHarnessState {
  nowMs: number;
  nextId: number;
  authUsers: Map<string, MockAuthRecord>;
  tokenToUserId: Map<string, string>;
  tables: Record<string, Record<string, unknown>[]>;
  rateBuckets: Map<string, RateBucketState>;
  sentEmails: Array<{ to: string; subject: string; html: string; text: string }>;
  sentSms: Array<{ to: string; otpCode?: string; text: string; templateCode: string }>;
  capturedLogs: CapturedLogLine[];
  failBootstrapRpc?: string | null;
}

const ROLE_PERMISSIONS_MAP: Record<string, string[]> = {
  SUPER_ADMIN: [
    'USERS_CREATE',
    'USERS_EDIT',
    'CREDENTIALS_RESEND',
    'COMMS_VIEW',
    'COMMS_TEST',
    'COMMS_RETRY',
    'SECURITY_SETTINGS_EDIT',
  ],
  COLLEGE_ADMIN: [
    'USERS_CREATE',
    'USERS_EDIT',
    'CREDENTIALS_RESEND',
    'COMMS_VIEW',
    'COMMS_RETRY',
  ],
  ACADEMIC_COORDINATOR: [],
  SUBJECT_INCHARGE: [],
  FACULTY: [],
};

export function createTestConfig(
  overrides: Partial<EdgeConfig> = {}
): EdgeConfig {
  return {
    supabaseUrl: 'https://test-project.supabase.co',
    publishableKey: 'sb_publishable_test_key_1234567890',
    secretKey: ['sb_secret', 'test_key_1234567890'].join('_'),
    appPublicUrl: 'https://results.klecollege.edu.in',
    allowedOrigins: ['https://results.klecollege.edu.in', 'http://localhost:3000'],
    appEnv: 'development',
    otpHmacSecret: 'test-hmac-secret-at-least-32-chars-long',
    otpLength: 6,
    otpTtlMin: 10,
    otpMaxAttempts: 5,
    otpResendCooldownSec: 60,
    otpMaxSendsPerHour: 5,
    activationTtlHours: 72,
    loginMaxFailures: 5,
    loginLockMinutes: 15,
    emailDriver: 'resend',
    mailFrom: 'KLE Result Portal <noreply@klecollege.edu.in>',
    mailReplyTo: 'examcell@klecollege.edu.in',
    resendApiKey: 're_test_key',
    brevoApiKey: 'xkeysib_test_key',
    smtpHost: '',
    smtpPort: 2587,
    smtpSecure: false,
    smtpUser: '',
    smtpPass: '',
    smtpTimeoutMs: 10000,
    smsDriver: 'demo',
    msg91AuthKey: 'msg91_test_authkey',
    msg91OtpTemplateId: 'tpl_dlt_otp',
    msg91OtpVar: 'OTP',
    msg91SenderId: 'KLECOL',
    demoShowOtp: true,
    cronSecret: 'test-cron-secret-1234567890',
    setupCode: 'test-long-setup-code-for-bootstrap-123456',
    ...overrides,
  };
}

export function createMockState(): MockHarnessState {
  const nowMs = Date.UTC(2026, 11, 17, 12, 0, 0);
  const state: MockHarnessState = {
    nowMs,
    nextId: 100,
    authUsers: new Map(),
    tokenToUserId: new Map(),
    tables: {
      profiles: [],
      roles: [
        { id: 1, role_code: 'SUPER_ADMIN' },
        { id: 2, role_code: 'COLLEGE_ADMIN' },
        { id: 3, role_code: 'ACADEMIC_COORDINATOR' },
        { id: 4, role_code: 'SUBJECT_INCHARGE' },
        { id: 5, role_code: 'FACULTY' },
      ],
      user_roles: [],
      colleges: [
        { id: 1, college_code: 'KLE-RLS', college_name: 'KLE Society RLS Institute', is_active: true },
      ],
      courses: [
        { id: 1, course_code: 'BCA', course_name: 'Bachelor of Computer Applications' },
        { id: 2, course_code: 'MCA', course_name: 'Master of Computer Applications' },
      ],
      user_data_scopes: [],
      otp_challenges: [],
      onboarding_tokens: [],
      login_events: [],
      audit_logs: [],
      notification_logs: [],
      notifications: [],
      communication_settings: [
        {
          college_id: 1,
          setting_key: 'require_login_otp',
          setting_value: 'false',
          is_secret: false,
        },
      ],
    },
    rateBuckets: new Map(),
    sentEmails: [],
    sentSms: [],
    capturedLogs: [],
  };

  seedUser(state, {
    id: '00000000-0000-0000-0000-000000000001',
    username: 'superadmin',
    email: 'superadmin@kle.edu',
    password: 'Super@2026!',
    phone: '+919845000001',
    fullName: 'Dr. Ramesh Patil',
    roles: ['SUPER_ADMIN'],
    courseIds: [],
    status: 'active',
  });

  seedUser(state, {
    id: '00000000-0000-0000-0000-000000000002',
    username: 'admin.bca',
    email: 'admin@kle.edu',
    password: 'Admin@2026!',
    phone: '+919845000002',
    fullName: 'Dr. Sunita Deshmukh',
    roles: ['COLLEGE_ADMIN'],
    courseIds: [1],
    status: 'active',
  });

  seedUser(state, {
    id: '00000000-0000-0000-0000-000000000003',
    username: 'faculty.bca',
    email: 'faculty@kle.edu',
    password: 'Faculty@2026!',
    phone: '+919845000003',
    fullName: 'Prof. Mahesh Kulkarni',
    roles: ['FACULTY'],
    courseIds: [1],
    status: 'active',
  });

  return state;
}

export function seedUser(
  state: MockHarnessState,
  opts: {
    id: string;
    username: string;
    email: string;
    password: string;
    phone: string;
    fullName: string;
    roles: string[];
    courseIds: (number | string)[];
    status: 'invited' | 'active' | 'inactive' | 'locked';
    activationExpiresAt?: string | null;
  }
): void {
  state.authUsers.set(opts.id, {
    id: opts.id,
    email: opts.email,
    password: opts.password,
    bannedUntilMs: opts.status === 'inactive' ? Number.MAX_SAFE_INTEGER : null,
    activeTokens: new Set(),
  });
  state.tables.profiles.push({
    id: opts.id,
    college_id: 1,
    username: opts.username,
    email: opts.email,
    phone: opts.phone,
    full_name: opts.fullName,
    designation: 'Staff',
    department: 'Computer Applications',
    employee_code: `EMP-${opts.id.slice(-3)}`,
    account_status: opts.status,
    activation_expires_at: opts.activationExpiresAt ?? null,
    activation_expiry_notified_at: null,
    must_change_password: opts.status === 'invited',
    activated_at: opts.status === 'active' ? new Date(state.nowMs).toISOString() : null,
    failed_login_count: 0,
    locked_until: null,
    password_changed_at: null,
    last_login_at: null,
  });

  for (const rCode of opts.roles) {
    const roleRow = state.tables.roles.find((r) => r.role_code === rCode);
    if (roleRow) {
      state.tables.user_roles.push({
        user_id: opts.id,
        role_id: roleRow.id,
        role_code: rCode,
      });
    }
  }

  for (const cid of opts.courseIds) {
    state.tables.user_data_scopes.push({
      id: ++state.nextId,
      user_id: opts.id,
      scope_type: 'course',
      course_id: cid,
      scope_label: `Course ${cid}`,
      access_level: 'WRITE',
      valid_from: '2026-06-01',
      is_active: true,
    });
  }
}

export function issueTestBearerToken(state: MockHarnessState, userId: string): string {
  const token = `tok_${userId}_${++state.nextId}`;
  const authRec = state.authUsers.get(userId);
  if (authRec) {
    authRec.activeTokens.add(token);
  }
  state.tokenToUserId.set(token, userId);
  return `Bearer ${token}`;
}

class MockFilterBuilder implements FilterBuilder {
  private mode: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private insertPayload: Record<string, unknown>[] = [];
  private updatePayload: Record<string, unknown> = {};
  private predicates: Array<(row: Record<string, unknown>) => boolean> = [];
  private sortCol: string | null = null;
  private sortAsc = true;
  private rowLimit: number | null = null;
  private selectCols = '*';

  constructor(
    private readonly state: MockHarnessState,
    private readonly table: string
  ) {}

  select(columns = '*'): FilterBuilder {
    this.selectCols = columns;
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]): FilterBuilder {
    this.mode = 'insert';
    this.insertPayload = Array.isArray(values) ? values : [values];
    return this;
  }

  update(values: Record<string, unknown>): FilterBuilder {
    this.mode = 'update';
    this.updatePayload = values;
    return this;
  }

  delete(): FilterBuilder {
    this.mode = 'delete';
    return this;
  }

  private resolveColumn(row: Record<string, unknown>, col: string): unknown {
    if (this.table === 'user_roles' && (col === 'roles.role_code' || col === 'role_code')) {
      if (col === 'role_code' && typeof row.role_code === 'string') {
        return row.role_code;
      }
      const r = this.state.tables.roles.find((role) => role.id === row.role_id);
      return r?.role_code;
    }
    return row[col];
  }

  eq(column: string, value: unknown): FilterBuilder {
    this.predicates.push(
      (row) => String(this.resolveColumn(row, column)) === String(value) &&
        this.resolveColumn(row, column) !== undefined &&
        this.resolveColumn(row, column) !== null
    );
    return this;
  }

  neq(column: string, value: unknown): FilterBuilder {
    this.predicates.push(
      (row) => String(this.resolveColumn(row, column)) !== String(value)
    );
    return this;
  }

  in(column: string, values: unknown[]): FilterBuilder {
    const strSet = new Set(values.map(String));
    this.predicates.push((row) =>
      strSet.has(String(this.resolveColumn(row, column)))
    );
    return this;
  }

  is(column: string, value: null | boolean): FilterBuilder {
    this.predicates.push((row) => {
      const v = this.resolveColumn(row, column);
      if (value === null) return v === null || v === undefined;
      return v === value;
    });
    return this;
  }

  not(column: string, _op: string, value: unknown): FilterBuilder {
    this.predicates.push(
      (row) => this.resolveColumn(row, column) !== value
    );
    return this;
  }

  lt(column: string, value: unknown): FilterBuilder {
    this.predicates.push(
      (row) => String(this.resolveColumn(row, column) ?? '') < String(value)
    );
    return this;
  }

  lte(column: string, value: unknown): FilterBuilder {
    this.predicates.push(
      (row) => String(this.resolveColumn(row, column) ?? '') <= String(value)
    );
    return this;
  }

  gt(column: string, value: unknown): FilterBuilder {
    this.predicates.push(
      (row) => String(this.resolveColumn(row, column) ?? '') > String(value)
    );
    return this;
  }

  gte(column: string, value: unknown): FilterBuilder {
    this.predicates.push(
      (row) => String(this.resolveColumn(row, column) ?? '') >= String(value)
    );
    return this;
  }

  order(column: string, opts?: { ascending?: boolean }): FilterBuilder {
    this.sortCol = column;
    this.sortAsc = opts?.ascending !== false;
    return this;
  }

  limit(count: number): FilterBuilder {
    this.rowLimit = count;
    return this;
  }

  private enrichRow(row: Record<string, unknown>): Record<string, unknown> {
    const cloned = { ...row };
    if (
      this.table === 'user_roles' &&
      this.selectCols.includes('roles')
    ) {
      const roleRow = this.state.tables.roles.find((r) => r.id === row.role_id);
      cloned.roles = roleRow ? { role_code: roleRow.role_code } : null;
    }
    return cloned;
  }

  private execute(): QueryResult<Record<string, unknown>[]> {
    const tableRows = this.state.tables[this.table] ?? (this.state.tables[this.table] = []);

    if (this.mode === 'insert') {
      const inserted = this.insertPayload.map((item) => {
        const rec: Record<string, unknown> = {
          ...(item.id === undefined ? { id: ++this.state.nextId } : {}),
          created_at: new Date(this.state.nowMs).toISOString(),
          ...item,
        };
        tableRows.push(rec);
        return this.enrichRow(rec);
      });
      return { data: inserted, error: null };
    }

    const matches = tableRows.filter((row) =>
      this.predicates.every((fn) => fn(row))
    );

    if (this.mode === 'update') {
      for (const row of matches) {
        Object.assign(row, this.updatePayload);
      }
      return { data: matches.map((r) => this.enrichRow(r)), error: null };
    }

    if (this.mode === 'delete') {
      const remaining = tableRows.filter((row) => !matches.includes(row));
      this.state.tables[this.table] = remaining;
      return { data: matches, error: null };
    }

    let result = matches.map((r) => this.enrichRow(r));
    if (this.sortCol) {
      const col = this.sortCol;
      const dir = this.sortAsc ? 1 : -1;
      result.sort((a, b) =>
        String(a[col] ?? '') < String(b[col] ?? '')
          ? -dir
          : String(a[col] ?? '') > String(b[col] ?? '')
          ? dir
          : 0
      );
    }
    if (this.rowLimit !== null) {
      result = result.slice(0, this.rowLimit);
    }
    return { data: result, error: null };
  }

  async maybeSingle<T = Record<string, unknown>>(): Promise<QueryResult<T>> {
    const res = this.execute();
    if (res.error) return { data: null, error: res.error };
    const first = res.data?.[0] ?? null;
    return { data: first as T | null, error: null };
  }

  async single<T = Record<string, unknown>>(): Promise<QueryResult<T>> {
    const res = this.execute();
    if (res.error) return { data: null, error: res.error };
    const first = res.data?.[0];
    if (!first) {
      return { data: null, error: { message: 'Row not found' } };
    }
    return { data: first as T, error: null };
  }

  then<TResult1 = QueryResult<Record<string, unknown>[]>, TResult2 = never>(
    onfulfilled?:
      | ((
          value: QueryResult<Record<string, unknown>[]>
        ) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

export function createMockClientFactory(
  state: MockHarnessState
): ClientFactory {
  const makeClient = (callerAuthHeader?: string): DbClientLike => {
    const callerToken = callerAuthHeader?.replace(/^Bearer\s+/i, '').trim() ?? '';
    const callerUserId = callerToken
      ? state.tokenToUserId.get(callerToken) ?? null
      : null;

    const resolveRoles = (uid: string): string[] => {
      const roleIds = state.tables.user_roles
        .filter((ur) => ur.user_id === uid)
        .map((ur) => ur.role_id);
      return roleIds
        .map((rid) => state.tables.roles.find((r) => r.id === rid)?.role_code as string)
        .filter(Boolean);
    };

    const resolvePermissions = (roles: string[]): string[] => {
      const set = new Set<string>();
      for (const r of roles) {
        for (const p of ROLE_PERMISSIONS_MAP[r] ?? []) set.add(p);
      }
      return Array.from(set);
    };

    return {
      from(table: string): FilterBuilder {
        return new MockFilterBuilder(state, table);
      },
      async rpc<T = unknown>(
        fn: string,
        params: Record<string, unknown> = {}
      ): Promise<QueryResult<T>> {
        if (fn === 'get_my_context') {
          if (!callerUserId) {
            return { data: null, error: { message: 'Unauthenticated' } };
          }
          const prof = state.tables.profiles.find((p) => p.id === callerUserId);
          if (!prof) {
            return { data: null, error: { message: 'Profile not found' } };
          }
          const roles = resolveRoles(callerUserId);
          const permissions = resolvePermissions(roles);
          const courseIds = state.tables.user_data_scopes
            .filter(
              (s) =>
                s.user_id === callerUserId &&
                s.scope_type === 'course' &&
                s.is_active === true
            )
            .map((s) => s.course_id);
          return {
            data: {
              user_id: prof.id,
              college_id: prof.college_id,
              username: prof.username,
              email: prof.email,
              full_name: prof.full_name,
              account_status: prof.account_status,
              roles,
              permissions,
              course_ids: courseIds,
            } as T,
            error: null,
          };
        }

        if (fn === 'has_permission') {
          if (!callerUserId) return { data: false as T, error: null };
          const roles = resolveRoles(callerUserId);
          const perms = resolvePermissions(roles);
          const permCode = String(params.p_permission ?? '');
          return {
            data: perms.includes(permCode) as T,
            error: null,
          };
        }

        if (fn === 'consume_rate_limit') {
          const key = String(params.p_bucket_key ?? '');
          const maxCount = Number(params.p_max_count ?? 5);
          const windowSec = Number(params.p_window_seconds ?? 60);
          const existing = state.rateBuckets.get(key);
          if (!existing || existing.resetAtMs <= state.nowMs) {
            state.rateBuckets.set(key, {
              count: 1,
              resetAtMs: state.nowMs + windowSec * 1000,
            });
            return {
              data: {
                allowed: true,
                remaining: Math.max(0, maxCount - 1),
                retry_after_seconds: windowSec,
              } as T,
              error: null,
            };
          }
          if (existing.count >= maxCount) {
            const retryAfter = Math.max(
              1,
              Math.ceil((existing.resetAtMs - state.nowMs) / 1000)
            );
            return {
              data: {
                allowed: false,
                remaining: 0,
                retry_after_seconds: retryAfter,
              } as T,
              error: null,
            };
          }
          existing.count += 1;
          return {
            data: {
              allowed: true,
              remaining: Math.max(0, maxCount - existing.count),
              retry_after_seconds: Math.max(
                1,
                Math.ceil((existing.resetAtMs - state.nowMs) / 1000)
              ),
            } as T,
            error: null,
          };
        }

        if (fn === 'admin_provision_user') {
          const uid = String(params.p_user_id);
          const actorId = String(params.p_actor_user_id ?? '');
          const roles = Array.from(new Set((params.p_roles as string[]) ?? []));
          const courseIds = (params.p_course_ids as (number | string)[]) ?? [];
          const actorRoleCodes = state.tables.user_roles
            .filter((ur) => String(ur.user_id) === actorId)
            .map((ur) => {
              if (typeof ur.role_code === 'string') return ur.role_code;
              const roleRow = state.tables.roles.find((r) => r.id === ur.role_id);
              return String(roleRow?.role_code ?? '');
            });
          const actorIsSuper = actorRoleCodes.includes('SUPER_ADMIN');
          if (actorIsSuper) {
            if (roles.length !== 1 || roles[0] !== 'COLLEGE_ADMIN') {
              return {
                data: null,
                error: { message: 'You do not have permission to assign the requested role.' },
              };
            }
            if (courseIds.length !== 1) {
              return {
                data: null,
                error: { message: 'College Admin requires exactly one course' },
              };
            }
          } else if (roles.includes('SUPER_ADMIN') || roles.includes('COLLEGE_ADMIN')) {
            return {
              data: null,
              error: { message: 'You do not have permission to assign the requested role.' },
            };
          } else if (roles.includes('COLLEGE_ADMIN') && courseIds.length !== 1) {
            return {
              data: null,
              error: { message: 'College Admin requires exactly one course' },
            };
          }
          state.tables.profiles.push({
            id: uid,
            college_id: params.p_college_id ?? 1,
            username: params.p_username,
            email: params.p_email,
            phone: params.p_phone,
            full_name: params.p_full_name,
            employee_code: params.p_employee_code ?? null,
            designation: params.p_designation,
            department: params.p_department,
            account_status: 'invited',
            activation_expires_at: params.p_activation_expires_at ?? null,
            activation_expiry_notified_at: null,
            must_change_password: true,
            activated_at: null,
            failed_login_count: 0,
            locked_until: null,
            password_changed_at: null,
            last_login_at: null,
          });
          for (const rc of roles) {
            const roleRow = state.tables.roles.find((r) => r.role_code === rc);
            if (roleRow) {
              state.tables.user_roles.push({ user_id: uid, role_id: roleRow.id });
            }
          }
          for (const cid of courseIds) {
            state.tables.user_data_scopes.push({
              id: ++state.nextId,
              user_id: uid,
              scope_type: 'course',
              course_id: cid,
              scope_label: `Course ${cid}`,
              access_level: 'WRITE',
              valid_from: '2026-06-01',
              is_active: true,
            });
          }
          return { data: { user_id: uid } as T, error: null };
        }

        if (fn === 'bootstrap_first_super_admin') {
          if (state.failBootstrapRpc) {
            return { data: null, error: { message: state.failBootstrapRpc } };
          }
          const hasSuper = state.tables.user_roles.some((ur) => {
            if (ur.role_code === 'SUPER_ADMIN') return true;
            const roleRow = state.tables.roles.find((r) => r.id === ur.role_id);
            return roleRow?.role_code === 'SUPER_ADMIN';
          });
          if (hasSuper) {
            return { data: null, error: { message: 'Setup is not available.' } };
          }
          const uid = String(params.p_user_id);
          const rawBase = String(params.p_username ?? 'superadmin').toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'superadmin';
          let username = rawBase;
          let suffix = 1;
          while (state.tables.profiles.some((p) => String(p.username).toLowerCase() === username)) {
            suffix += 1;
            username = `${rawBase}${suffix}`;
          }
          const collegeRow = state.tables.colleges.find((c) => c.is_active !== false);
          const collegeId = collegeRow?.id ?? 1;
          const nowIso = new Date(state.nowMs).toISOString();
          state.tables.profiles.push({
            id: uid,
            college_id: collegeId,
            username,
            email: String(params.p_email ?? '').toLowerCase(),
            phone: String(params.p_phone ?? ''),
            full_name: String(params.p_full_name ?? ''),
            designation: 'Super Admin',
            department: 'Administration',
            employee_code: null,
            account_status: 'active',
            created_via: 'SEED',
            must_change_password: false,
            activated_at: nowIso,
            activation_expires_at: null,
            activation_expiry_notified_at: null,
            failed_login_count: 0,
            locked_until: null,
            password_changed_at: null,
            last_login_at: null,
          });
          const superRole = state.tables.roles.find((r) => r.role_code === 'SUPER_ADMIN');
          state.tables.user_roles.push({
            user_id: uid,
            role_id: superRole?.id ?? 1,
            role_code: 'SUPER_ADMIN',
          });
          return {
            data: { user_id: uid, college_id: collegeId, username } as T,
            error: null,
          };
        }

        if (fn === 'purge_expired_security_rows') {
          return { data: { ok: true } as T, error: null };
        }

        return { data: null, error: { message: `Unknown RPC ${fn}` } };
      },
      auth: {
        async getUser(
          jwt?: string
        ): Promise<QueryResult<{ user: AuthUserSummary | null }>> {
          const tok = (jwt ?? callerToken).trim();
          const uid = state.tokenToUserId.get(tok);
          if (!uid) {
            return { data: { user: null }, error: { message: 'Invalid JWT' } };
          }
          const rec = state.authUsers.get(uid);
          if (!rec || !rec.activeTokens.has(tok)) {
            return { data: { user: null }, error: { message: 'Session revoked' } };
          }
          return {
            data: { user: { id: rec.id, email: rec.email } },
            error: null,
          };
        },
        async signInWithPassword(credentials) {
          const emailLower = credentials.email.trim().toLowerCase();
          const found = Array.from(state.authUsers.values()).find(
            (u) => u.email.toLowerCase() === emailLower
          );
          if (!found || found.password !== credentials.password) {
            return {
              data: { user: null, session: null },
              error: { message: 'Invalid login credentials' },
            };
          }
          if (found.bannedUntilMs && found.bannedUntilMs > state.nowMs) {
            return {
              data: { user: null, session: null },
              error: { message: 'User is banned' },
            };
          }
          const rawTok = `tok_${found.id}_${++state.nextId}`;
          found.activeTokens.add(rawTok);
          state.tokenToUserId.set(rawTok, found.id);
          return {
            data: {
              user: { id: found.id, email: found.email },
              session: {
                access_token: rawTok,
                refresh_token: `ref_${rawTok}`,
                expires_in: 3600,
                user: { id: found.id, email: found.email },
              },
            },
            error: null,
          };
        },
        async signOut() {
          return { error: null };
        },
        admin: {
          async createUser(params) {
            const emailLower = params.email.trim().toLowerCase();
            const exists = Array.from(state.authUsers.values()).some(
              (u) => u.email.toLowerCase() === emailLower
            );
            if (exists) {
              return {
                data: { user: null },
                error: { message: 'User already registered' },
              };
            }
            const id = crypto.randomUUID();
            state.authUsers.set(id, {
              id,
              email: emailLower,
              password: params.password,
              bannedUntilMs: null,
              activeTokens: new Set(),
            });
            return {
              data: { user: { id, email: emailLower } },
              error: null,
            };
          },
          async deleteUser(userId: string) {
            state.authUsers.delete(userId);
            return { data: {}, error: null };
          },
          async updateUserById(userId: string, attrs) {
            const rec = state.authUsers.get(userId);
            if (!rec) {
              return {
                data: { user: null },
                error: { message: 'Auth user not found' },
              };
            }
            if (attrs.password !== undefined) {
              rec.password = attrs.password;
            }
            if (attrs.ban_duration === 'none') {
              rec.bannedUntilMs = null;
            } else if (attrs.ban_duration) {
              rec.bannedUntilMs = Number.MAX_SAFE_INTEGER;
              rec.activeTokens.clear();
            }
            return {
              data: { user: { id: rec.id, email: rec.email } },
              error: null,
            };
          },
          async signOut(jwt: string, scope = 'local') {
            const uid = state.tokenToUserId.get(jwt);
            if (!uid) return { error: null };
            const rec = state.authUsers.get(uid);
            if (!rec) return { error: null };
            if (scope === 'global') {
              rec.activeTokens.clear();
            } else if (scope === 'others') {
              for (const t of Array.from(rec.activeTokens)) {
                if (t !== jwt) rec.activeTokens.delete(t);
              }
            } else {
              rec.activeTokens.delete(jwt);
            }
            return { error: null };
          },
        },
      },
    };
  };

  return {
    admin: () => makeClient(),
    user: (authHeader: string) => makeClient(authHeader),
    throwaway: () => makeClient(),
  };
}

export function createRecordingEmailDriver(
  state: MockHarnessState
): EmailDriverImpl {
  return async (_cfg, msg: SendEmailParams) => {
    state.sentEmails.push({ ...msg });
    return { ok: true, providerReference: `rec-${Date.now()}` };
  };
}

export function createFakeSmsDriver(state: MockHarnessState): SmsDriverImpl {
  return async (cfg, msg: SmsMessage) => {
    if (
      cfg.appEnv === 'production' &&
      (cfg.smsDriver === 'demo' || cfg.smsDriver === 'console')
    ) {
      throw new Error(`SMS_DRIVER=${cfg.smsDriver} prohibited in production`);
    }
    state.sentSms.push({ ...msg });
    return { provider: 'fake-sms', messageId: `sms-${Date.now()}` };
  };
}

export function createCapturingLogger(state: MockHarnessState): SafeLogger {
  return createSafeLogger((level, line) => {
    state.capturedLogs.push({ level, line });
  });
}

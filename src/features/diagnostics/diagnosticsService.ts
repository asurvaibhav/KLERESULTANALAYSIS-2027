import { getAppEnv } from '@/src/config/env';
import {
  getSingleSupabaseClient,
  setSupabaseConnectionStatus,
} from '@/src/lib/supabase';
import {
  EDGE_FUNCTION_NAMES,
  getBrowserOrigin,
} from '@/src/services/supabase/supabaseClient';

export interface CheckResult {
  title: string;
  passed: boolean;
  summary: string;
  details?: Record<string, unknown> | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface TableReadCheck {
  table: string;
  passed: boolean;
  count: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export type EdgeFunctionReachabilityStatus =
  | 'deployed'
  | 'not deployed (404)'
  | 'blocked by CORS'
  | 'network error';

export interface EdgeFunctionReachabilityRow {
  name: string;
  status: EdgeFunctionReachabilityStatus;
  httpStatus: number | null;
  details: string;
}

export interface DiagnosticsReport {
  timestamp: string;
  envCheck: CheckResult;
  modeCheck: CheckResult;
  connectionCheck: CheckResult;
  edgeFunctionsCheck: CheckResult;
  edgeFunctionReachability: EdgeFunctionReachabilityRow[];
  browserOrigin: string;
  sessionCheck: CheckResult;
  contextCheck: CheckResult;
  readAccessChecks: TableReadCheck[];
  writePathCheck: CheckResult;
  mostLikelyCause: string;
}

const CORE_TABLES = [
  'colleges',
  'programme_levels',
  'roles',
  'permissions',
  'role_permissions',
  'profiles',
  'user_roles',
  'user_data_scopes',
  'courses',
  'semesters',
  'divisions',
  'subjects',
  'academic_years',
  'academic_offerings',
  'faculty_offering_assignments',
  'students',
  'student_enrolments',
  'exam_types',
  'exam_instances',
  'assessment_configs',
  'marks_submissions',
  'marks_entries',
  'marks_entry_history',
  'import_batches',
  'import_row_errors',
  'notifications',
  'notification_preferences',
  'notification_logs',
  'communication_settings',
  'audit_logs',
  'login_events',
] as const;

export async function runDiagnostics(): Promise<DiagnosticsReport> {
  const env = getAppEnv();

  // 1. Environment Check (never prints any key value)
  const envPassed = Boolean(env.supabaseUrl && env.supabasePublicKey);
  const envCheck: CheckResult = {
    title: '1. Environment Configuration',
    passed: envPassed,
    summary: envPassed
      ? `Configured for project host: ${env.projectHost} (${env.urlSource === 'env' ? 'from VITE_SUPABASE_URL' : 'from public default URL'})`
      : env.publicKeyIssue ?? 'Missing valid Supabase Public API Key',
    details: {
      supabaseUrlDefined: env.supabaseUrlDefined,
      projectHost: env.projectHost,
      urlSource: env.urlSource,
      urlHadQuotesOrWhitespace: env.urlHadQuotes || env.urlHadWhitespace,
      urlHadQuotes: env.urlHadQuotes,
      urlHadWhitespace: env.urlHadWhitespace,
      urlLength: env.urlLength,
      urlIssue: env.urlIssue,
      publicKeyDefined: env.publicKeyDefined,
      publicKeyVariable: env.publicKeyVarName ?? 'none',
      publicKeyLength: env.publicKeyLength,
      publicKeyStyle: env.publicKeyStyle,
      publicKeyHadQuotesOrWhitespace:
        env.publicKeyHadQuotes || env.publicKeyHadWhitespace,
      publicKeyIssue: env.publicKeyIssue,
      edgeFunctionsUrl: env.edgeFunctionsUrl,
      apiBaseUrlDefined: Boolean(env.apiBaseUrl),
    },
    errorCode: envPassed ? null : 'ENV_INVALID_OR_MISSING',
    errorMessage: envPassed
      ? null
      : `${env.publicKeyIssue ?? 'VITE_SUPABASE_ANON_KEY is missing'}. In AI Studio add it in the Secrets / Environment panel with the exact name, no quotes, no spaces.`,
  };

  // 2. Mode Check
  const modeCheck: CheckResult = {
    title: '2. Operating Mode & Active Adapters',
    passed: true,
    summary: 'Direct Supabase mode active (mock layer removed)',
    details: {
      mockMode: false,
      authAdapter: 'Supabase Auth & Edge Functions',
      usersAdapter: 'Supabase profiles & admin Edge Functions',
      studentsAdapter: 'Supabase students & student_enrolments',
      marksAdapter: 'Supabase marks_submissions, marks_entries & RPC',
      analyticsAdapter: 'Supabase SQL views & calc engine',
    },
  };

  // Determine active session BEFORE making any .from() calls so signed-out mode never queries tables
  const browserOrigin = getBrowserOrigin();
  let client: ReturnType<typeof getSingleSupabaseClient> | null = null;
  let sessionUserId: string | null = null;
  let sessionUserEmail: string | null = null;
  let sessionExpiresAt: string | null = null;
  let sessionError: { name: string; message: string } | null = null;

  if (envPassed) {
    try {
      client = getSingleSupabaseClient();
      const { data: sessionData, error: sessionErr } = await client.auth.getSession();
      if (sessionErr) {
        sessionError = { name: sessionErr.name, message: sessionErr.message };
      } else if (sessionData.session) {
        sessionUserId = sessionData.session.user.id;
        sessionUserEmail = sessionData.session.user.email ?? null;
        sessionExpiresAt = sessionData.session.expires_at
          ? new Date(sessionData.session.expires_at * 1000).toISOString()
          : null;
      }
    } catch (err) {
      sessionError = {
        name: 'SESSION_EXCEPTION',
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // 3. Connection Check (Auth health when signed out; REST table check only when signed in)
  let connectionCheck: CheckResult;
  if (!envPassed || !client) {
    setSupabaseConnectionStatus('failed');
    connectionCheck = {
      title: '3. Supabase Connection',
      passed: false,
      summary: 'Skipped: valid public key missing',
      errorCode: 'CLIENT_NOT_INITIALIZED',
      errorMessage: `Cannot connect to Supabase host "${env.projectHost}" without a valid public key.`,
    };
  } else if (!sessionUserId) {
    try {
      const healthUrl = `${env.supabaseUrl.replace(/\/+$/, '')}/auth/v1/health`;
      const healthRes = await fetch(healthUrl, {
        method: 'GET',
        headers: { apikey: env.supabasePublicKey },
      });
      if (healthRes.ok) {
        setSupabaseConnectionStatus('connected');
        connectionCheck = {
          title: '3. Supabase Connection',
          passed: true,
          summary: `HTTP ${healthRes.status} from ${env.projectHost} (Auth health reachable; signed-out mode skips table queries)`,
          details: {
            projectHost: env.projectHost,
            endpoint: '/auth/v1/health',
            status: healthRes.status,
            statusText: healthRes.statusText || 'OK',
          },
        };
      } else {
        setSupabaseConnectionStatus('failed');
        connectionCheck = {
          title: '3. Supabase Connection',
          passed: false,
          summary: `HTTP ${healthRes.status} from ${env.projectHost}`,
          errorCode: `HTTP_${healthRes.status}`,
          errorMessage: `Health check returned status ${healthRes.status}: ${healthRes.statusText}`,
          details: {
            projectHost: env.projectHost,
            endpoint: '/auth/v1/health',
            status: healthRes.status,
          },
        };
      }
    } catch (err) {
      setSupabaseConnectionStatus('failed');
      const msg = err instanceof Error ? err.message : String(err);
      connectionCheck = {
        title: '3. Supabase Connection',
        passed: false,
        summary: `Connection error for host ${env.projectHost}`,
        errorCode: 'CONNECTION_EXCEPTION',
        errorMessage: msg,
        details: { projectHost: env.projectHost },
      };
    }
  } else {
    try {
      const res = await client.from('colleges').select('id', { count: 'exact', head: true });
      if (res.error) {
        setSupabaseConnectionStatus('failed');
        connectionCheck = {
          title: '3. Supabase Connection',
          passed: false,
          summary: `HTTP ${res.status || 'ERR'} from ${env.projectHost} (${res.error.code || 'ERROR'})`,
          errorCode: res.error.code,
          errorMessage: res.error.message,
          details: {
            projectHost: env.projectHost,
            status: res.status,
            statusText: res.statusText,
          },
        };
      } else {
        setSupabaseConnectionStatus('connected');
        connectionCheck = {
          title: '3. Supabase Connection',
          passed: true,
          summary: `HTTP ${res.status || 200} from ${env.projectHost} (reachable)`,
          details: {
            projectHost: env.projectHost,
            status: res.status || 200,
            statusText: res.statusText || 'OK',
          },
        };
      }
    } catch (err) {
      setSupabaseConnectionStatus('failed');
      const msg = err instanceof Error ? err.message : String(err);
      connectionCheck = {
        title: '3. Supabase Connection',
        passed: false,
        summary: `Connection error for host ${env.projectHost}`,
        errorCode: 'CONNECTION_EXCEPTION',
        errorMessage: msg,
        details: {
          projectHost: env.projectHost,
        },
      };
    }
  }

  // 4. Edge Functions Check (public-config + full reachability scan)
  let edgeFunctionsCheck: CheckResult;
  const edgeFunctionReachability: EdgeFunctionReachabilityRow[] = [];

  if (!env.edgeFunctionsUrl) {
    edgeFunctionsCheck = {
      title: '4. Edge Functions (public-config)',
      passed: false,
      summary: 'Edge Functions base URL is not configured',
      errorCode: 'URL_NOT_CONFIGURED',
      errorMessage: 'Unable to derive Edge Functions URL from Supabase project URL.',
    };
    for (const fn of EDGE_FUNCTION_NAMES) {
      edgeFunctionReachability.push({
        name: fn,
        status: 'network error',
        httpStatus: null,
        details: 'Edge Functions base URL is not configured.',
      });
    }
  } else {
    const publicConfigUrl = `${env.edgeFunctionsUrl}/public-config`;
    try {
      const edgeRes = await fetch(publicConfigUrl, {
        method: 'GET',
        headers: env.supabasePublicKey ? { apikey: env.supabasePublicKey } : {},
      });
      if (edgeRes.ok) {
        const body = (await edgeRes.json().catch(() => null)) as Record<string, unknown> | null;
        edgeFunctionsCheck = {
          title: '4. Edge Functions (public-config)',
          passed: true,
          summary: `reachable (HTTP ${edgeRes.status})`,
          details: {
            endpoint: publicConfigUrl,
            status: edgeRes.status,
            browserOrigin,
            ...(body ? { data: body.data ?? body } : {}),
          },
        };
      } else if (edgeRes.status === 404) {
        edgeFunctionsCheck = {
          title: '4. Edge Functions (public-config)',
          passed: false,
          summary: 'not deployed (404)',
          errorCode: '404_NOT_FOUND',
          errorMessage:
            'The public-config function returned 404. Deploy Edge Functions using: supabase functions deploy public-config --no-verify-jwt',
          details: { endpoint: publicConfigUrl, status: 404, browserOrigin },
        };
      } else {
        edgeFunctionsCheck = {
          title: '4. Edge Functions (public-config)',
          passed: false,
          summary: `HTTP ${edgeRes.status} from Edge Functions`,
          errorCode: `HTTP_${edgeRes.status}`,
          errorMessage: `Status ${edgeRes.status}: ${edgeRes.statusText}`,
          details: { endpoint: publicConfigUrl, status: edgeRes.status, browserOrigin },
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isFetchFailure =
        msg.includes('Failed to fetch') ||
        msg.includes('NetworkError') ||
        msg.includes('Load failed') ||
        msg.includes('CORS');
      const likelyCors =
        msg.includes('CORS') || (isFetchFailure && connectionCheck.passed);

      if (likelyCors) {
        edgeFunctionsCheck = {
          title: '4. Edge Functions (public-config)',
          passed: false,
          summary: `blocked by CORS (origin: ${browserOrigin})`,
          errorCode: 'CORS_BLOCKED',
          errorMessage: `Browser origin "${browserOrigin}" was blocked by CORS when calling ${publicConfigUrl}. Add "${browserOrigin}" to ALLOWED_ORIGINS in Supabase Edge Function secrets.`,
          details: {
            endpoint: publicConfigUrl,
            browserOrigin,
            addToAllowedOrigins: browserOrigin,
            cause: msg,
          },
        };
      } else {
        edgeFunctionsCheck = {
          title: '4. Edge Functions (public-config)',
          passed: false,
          summary: `network error (${env.projectHost})`,
          errorCode: 'NETWORK_ERROR',
          errorMessage: `Could not reach ${publicConfigUrl}: ${msg}`,
          details: { endpoint: publicConfigUrl, browserOrigin, projectHost: env.projectHost },
        };
      }
    }

    const probes = await Promise.all(
      EDGE_FUNCTION_NAMES.map(async (fn): Promise<EdgeFunctionReachabilityRow> => {
        const url = `${env.edgeFunctionsUrl}/${fn}`;
        const method = fn === 'public-config' ? 'GET' : 'OPTIONS';
        try {
          const res = await fetch(url, {
            method,
            headers:
              method === 'GET' && env.supabasePublicKey
                ? { apikey: env.supabasePublicKey }
                : method === 'OPTIONS'
                  ? {
                      'Access-Control-Request-Method': 'POST',
                      'Access-Control-Request-Headers': 'authorization,apikey,content-type',
                    }
                  : {},
          });
          if (res.status === 404) {
            return {
              name: fn,
              status: 'not deployed (404)',
              httpStatus: 404,
              details: `Deploy with: supabase functions deploy ${fn}`,
            };
          }
          return {
            name: fn,
            status: 'deployed',
            httpStatus: res.status,
            details: `${method} reached function (HTTP ${res.status}).`,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const isFetchFailure =
            msg.includes('Failed to fetch') ||
            msg.includes('NetworkError') ||
            msg.includes('Load failed') ||
            msg.includes('CORS');
          if (msg.includes('CORS') || (isFetchFailure && connectionCheck.passed)) {
            return {
              name: fn,
              status: 'blocked by CORS',
              httpStatus: null,
              details: `Origin ${browserOrigin} blocked. Add this exact value to ALLOWED_ORIGINS: ${browserOrigin}`,
            };
          }
          return {
            name: fn,
            status: 'network error',
            httpStatus: null,
            details: `Network error contacting ${url}: ${msg}`,
          };
        }
      })
    );
    edgeFunctionReachability.push(...probes);
  }

  // 5. Session Check
  let sessionCheck: CheckResult;
  if (!client) {
    sessionCheck = {
      title: '5. Supabase Auth Session',
      passed: false,
      summary: 'Skipped: Client not configured',
      errorCode: 'NO_CLIENT',
    };
  } else if (sessionError) {
    sessionCheck = {
      title: '5. Supabase Auth Session',
      passed: false,
      summary: 'Error checking session',
      errorCode: sessionError.name,
      errorMessage: sessionError.message,
    };
  } else if (sessionUserId) {
    sessionCheck = {
      title: '5. Supabase Auth Session',
      passed: true,
      summary: `Active session found for ${sessionUserEmail ?? 'user'}`,
      details: {
        userId: sessionUserId,
        email: sessionUserEmail,
        expiresAt: sessionExpiresAt,
      },
    };
  } else {
    sessionCheck = {
      title: '5. Supabase Auth Session',
      passed: false,
      summary: 'No active session (signed out)',
      details: { session: null },
    };
  }

  // 6. Context Check (get_my_context RPC)
  let contextCheck: CheckResult;
  if (!client || !sessionUserId) {
    contextCheck = {
      title: '6. User Context (get_my_context RPC)',
      passed: false,
      summary: 'Requires signed-in session',
      errorCode: 'SESSION_REQUIRED',
      errorMessage: 'Sign in as Super Admin or College Admin to inspect profile and context.',
    };
  } else {
    try {
      const { data: ctxData, error: ctxErr } = await client.rpc('get_my_context');
      if (ctxErr) {
        contextCheck = {
          title: '6. User Context (get_my_context RPC)',
          passed: false,
          summary: `RPC error: ${ctxErr.code || 'UNKNOWN'}`,
          errorCode: ctxErr.code,
          errorMessage: ctxErr.message,
        };
      } else if (!ctxData || !(ctxData as Record<string, unknown>).user_id) {
        contextCheck = {
          title: '6. User Context (get_my_context RPC)',
          passed: false,
          summary: 'Profile row missing in database',
          errorCode: 'PROFILE_MISSING',
          errorMessage:
            'User authenticated with Supabase Auth but has no matching row in public.profiles. Run 11_bootstrap_super_admin.sql.',
          details: { returned: ctxData },
        };
      } else {
        const raw = ctxData as Record<string, unknown>;
        const roles = Array.isArray(raw.roles) ? (raw.roles as string[]) : [];
        const perms = Array.isArray(raw.permissions) ? raw.permissions : [];
        const courseIds = Array.isArray(raw.course_ids) ? raw.course_ids : [];
        contextCheck = {
          title: '6. User Context (get_my_context RPC)',
          passed: true,
          summary: `Profile found (${raw.account_status ?? 'active'}), Roles: ${roles.join(', ') || 'None'}`,
          details: {
            profileExists: true,
            accountStatus: raw.account_status,
            roles,
            permissionsCount: perms.length,
            adminCourseIds: courseIds,
            currentAcademicYearId: raw.current_academic_year_id ?? null,
            collegeId: raw.college_id ?? null,
          },
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      contextCheck = {
        title: '6. User Context (get_my_context RPC)',
        passed: false,
        summary: 'Exception executing get_my_context',
        errorMessage: msg,
      };
    }
  }

  // 7. Read Access for Core Tables (never runs while signed out)
  const readAccessChecks: TableReadCheck[] = [];
  if (!client) {
    for (const table of CORE_TABLES) {
      readAccessChecks.push({
        table,
        passed: false,
        count: null,
        errorCode: 'NO_CLIENT',
        errorMessage: 'Client not configured',
      });
    }
  } else if (!sessionUserId) {
    for (const table of CORE_TABLES) {
      readAccessChecks.push({
        table,
        passed: false,
        count: null,
        errorCode: 'SESSION_REQUIRED',
        errorMessage: 'Sign in as an administrator to check table access.',
      });
    }
  } else {
    for (const table of CORE_TABLES) {
      try {
        const { count, error } = await client
          .from(table)
          .select('*', { count: 'exact', head: true });
        if (error) {
          readAccessChecks.push({
            table,
            passed: false,
            count: null,
            errorCode: error.code,
            errorMessage: error.message,
          });
        } else {
          readAccessChecks.push({
            table,
            passed: true,
            count: typeof count === 'number' ? count : 0,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        readAccessChecks.push({
          table,
          passed: false,
          count: null,
          errorCode: 'EXCEPTION',
          errorMessage: msg,
        });
      }
    }
  }

  // 8. Write Path Check (insert, read, delete on notification_preferences)
  let writePathCheck: CheckResult;
  if (!client || !sessionUserId) {
    writePathCheck = {
      title: '8. Write Path (notification_preferences roundtrip)',
      passed: false,
      summary: 'Requires signed-in session',
      errorCode: 'SESSION_REQUIRED',
      errorMessage: 'Sign in as an administrator to execute the write roundtrip check.',
    };
  } else {
    try {
      // Step A: Insert or upsert preference row
      const { data: inserted, error: insErr } = await client
        .from('notification_preferences')
        .upsert(
          {
            user_id: sessionUserId,
            email_notifications: true,
            sms_notifications: true,
            in_app_notifications: true,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' }
        )
        .select()
        .single();

      if (insErr || !inserted) {
        writePathCheck = {
          title: '8. Write Path (notification_preferences roundtrip)',
          passed: false,
          summary: `Insert failed: ${insErr?.code || 'NO_DATA'}`,
          errorCode: insErr?.code,
          errorMessage: insErr?.message || 'Insert returned no data.',
        };
      } else {
        // Step B: Read back
        const { data: readBack, error: readErr } = await client
          .from('notification_preferences')
          .select('*')
          .eq('user_id', sessionUserId)
          .single();

        if (readErr || !readBack) {
          writePathCheck = {
            title: '8. Write Path (notification_preferences roundtrip)',
            passed: false,
            summary: `Read back failed: ${readErr?.code || 'NO_DATA'}`,
            errorCode: readErr?.code,
            errorMessage: readErr?.message || 'Read back returned no data.',
          };
        } else {
          // Step C: Delete row
          const { error: delErr } = await client
            .from('notification_preferences')
            .delete()
            .eq('user_id', sessionUserId);

          if (delErr) {
            writePathCheck = {
              title: '8. Write Path (notification_preferences roundtrip)',
              passed: false,
              summary: `Cleanup delete failed: ${delErr.code}`,
              errorCode: delErr.code,
              errorMessage: delErr.message,
            };
          } else {
            writePathCheck = {
              title: '8. Write Path (notification_preferences roundtrip)',
              passed: true,
              summary: 'PASS: Inserted, verified, and cleaned up notification_preferences record',
            };
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      writePathCheck = {
        title: '8. Write Path (notification_preferences roundtrip)',
        passed: false,
        summary: 'Write test threw an unexpected exception',
        errorMessage: msg,
      };
    }
  }

  // 9. Derive Most Likely Cause
  let mostLikelyCause = '';
  if (!envPassed) {
    mostLikelyCause = `${env.publicKeyIssue ?? 'VITE_SUPABASE_ANON_KEY is missing'}. In AI Studio add it in the Secrets / Environment panel with the exact name, no quotes, no spaces.`;
  } else if (!connectionCheck.passed) {
    mostLikelyCause = `Cannot connect to Supabase host "${env.projectHost}". Check network connectivity, project status, or API key.`;
  } else if (!sessionCheck.passed) {
    mostLikelyCause =
      'No active session. You are currently signed out. Sign in as Super Admin or College Admin to verify database tables and write operations.';
  } else if (!contextCheck.passed) {
    if (contextCheck.errorCode === 'PROFILE_MISSING') {
      mostLikelyCause =
        'Profile row missing in public.profiles for the authenticated user. Run database/updated query/11_bootstrap_super_admin.sql in Supabase SQL editor.';
    } else {
      mostLikelyCause = `Context RPC error (${contextCheck.errorCode ?? 'unknown'}): ${contextCheck.errorMessage ?? 'Ensure all SQL functions are deployed.'}`;
    }
  } else {
    const failedRead = readAccessChecks.find((r) => !r.passed);
    if (failedRead) {
      if (failedRead.errorCode === '42P01') {
        mostLikelyCause = `Database table "${failedRead.table}" is missing. Run database/updated query/10_clean_rebuild.sql in Supabase SQL editor.`;
      } else if (failedRead.errorCode === '42501') {
        mostLikelyCause = `Permission denied (42501) on table "${failedRead.table}". Check RLS policies or user roles.`;
      } else {
        mostLikelyCause = `Query failed on table "${failedRead.table}" (${failedRead.errorCode}): ${failedRead.errorMessage}`;
      }
    } else if (!writePathCheck.passed) {
      if (writePathCheck.errorCode === '42P01') {
        mostLikelyCause =
          'Table "notification_preferences" does not exist yet. Run database/updated query/10_clean_rebuild.sql in Supabase SQL editor.';
      } else if (writePathCheck.errorCode === '42501') {
        mostLikelyCause =
          'Permission denied (42501) on write to notification_preferences. Run database/updated query/10_clean_rebuild.sql to establish RLS policies.';
      } else {
        mostLikelyCause = `Write path failed (${writePathCheck.errorCode}): ${writePathCheck.errorMessage}`;
      }
    } else if (!edgeFunctionsCheck.passed) {
      mostLikelyCause =
        'Database read/write is operational, but Supabase Edge Functions are not deployed yet. Deploy them via CLI.';
    } else {
      mostLikelyCause =
        'All systems operational. Connected to Supabase with valid session, active profile, read access, and verified write permissions.';
    }
  }

  return {
    timestamp: new Date().toISOString(),
    envCheck,
    modeCheck,
    connectionCheck,
    edgeFunctionsCheck,
    edgeFunctionReachability,
    browserOrigin,
    sessionCheck,
    contextCheck,
    readAccessChecks,
    writePathCheck,
    mostLikelyCause,
  };
}

import express, { type Express, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  getConfiguredAppPublicUrl,
  sendFacultyInviteEmail,
  sendOtpEmail,
} from './emailService.ts';

const MAX_RATE_BUCKETS = 10_000;
const INVITE_ADMIN_LIMIT = 30;
const INVITE_IP_LIMIT = 60;
const RATE_WINDOW_MS = 3_600_000;

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  COLLEGE_ADMIN: 'College Admin',
  ACADEMIC_COORDINATOR: 'Academic Coordinator',
  SUBJECT_INCHARGE: 'Subject In-Charge',
  FACULTY: 'Faculty',
};

export const inviteEmailRequestSchema = z
  .object({
    userId: z.string().trim().uuid('Valid target userId UUID is required.'),
    temporaryPassword: z
      .string()
      .regex(/^[A-Za-z0-9!@#$%^&*_-]{12}$/, 'Invalid temporary password format.'),
  })
  .strict();

export const activationOtpEmailRequestSchema = z
  .object({
    email: z.string().trim().email('Valid email address is required.').max(160),
    code: z.string().trim().regex(/^\d{4,6}$/, 'Verification code must be 4 or 6 digits.'),
    minutes: z.number().int().min(1).max(60).default(10),
  })
  .strict();

interface RateBucket {
  hits: number[];
  expiresAt: number;
}

interface VerifiedAdminCaller {
  token: string;
  supabaseUrl: string;
  publicKey: string;
  userId: string;
  fullName: string;
  roles: string[];
  courseIds: string[];
}

interface TargetProfileRow {
  id: string;
  full_name: string | null;
  email: string | null;
  username: string | null;
  account_status: string | null;
  activation_expires_at: string | null;
}

interface TargetRoleRow {
  role_code: string | null;
}

interface TargetScopeRow {
  course_id: string | number | null;
  scope_label: string | null;
}

interface CourseRow {
  id: string | number;
  course_code: string | null;
  course_name: string | null;
}

function createRateLimiter() {
  const buckets = new Map<string, RateBucket>();

  const prune = (now: number): void => {
    for (const [k, bucket] of buckets.entries()) {
      if (bucket.expiresAt <= now) {
        buckets.delete(k);
      }
    }
  };

  return (key: string, maxHits: number, windowMs: number): boolean => {
    const now = Date.now();
    const existing = buckets.get(key);
    const recent = existing ? existing.hits.filter((ts) => now - ts < windowMs) : [];
    if (recent.length >= maxHits) {
      buckets.set(key, { hits: recent, expiresAt: now + windowMs });
      return false;
    }

    if (!existing && buckets.size >= MAX_RATE_BUCKETS) {
      prune(now);
      while (buckets.size >= MAX_RATE_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
      }
    }

    recent.push(now);
    buckets.set(key, { hits: recent, expiresAt: now + windowMs });
    return true;
  };
}

function getSupabasePublicEnv(): { url: string; publicKey: string } {
  const rawUrl = (process.env.VITE_SUPABASE_URL ?? '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\/+$/, '');
  const rawKey = (
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  )
    .trim()
    .replace(/^["']|["']$/g, '');
  return { url: rawUrl, publicKey: rawKey };
}

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const appPublicUrl = getConfiguredAppPublicUrl();
  if (appPublicUrl) {
    origins.add(new URL(appPublicUrl).origin.toLowerCase());
  }
  const extra = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
  for (const candidate of extra) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        origins.add(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignore malformed origin entries so only valid origins are allowed
    }
  }
  return origins;
}

function isAllowedOriginRequest(req: Request): boolean {
  const originHeader = req.headers.origin;
  if (typeof originHeader !== 'string' || !originHeader.trim()) {
    return false;
  }
  const allowedOrigins = getAllowedOrigins();
  if (allowedOrigins.size === 0) {
    return false;
  }
  try {
    const parsedOrigin = new URL(originHeader.trim());
    if (parsedOrigin.protocol !== 'https:' && parsedOrigin.protocol !== 'http:') {
      return false;
    }
    return allowedOrigins.has(parsedOrigin.origin.toLowerCase());
  } catch {
    return false;
  }
}

async function verifyAdminCaller(req: Request): Promise<VerifiedAdminCaller | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  const { url, publicKey } = getSupabasePublicEnv();
  if (!url || !publicKey) return null;

  try {
    const userRes = await fetch(`${url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: publicKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!userRes.ok) return null;
    const authUser = (await userRes.json()) as { id?: string } | null;
    if (!authUser?.id) return null;

    const ctxRes = await fetch(`${url}/rest/v1/rpc/get_my_context`, {
      method: 'POST',
      headers: {
        apikey: publicKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    if (!ctxRes.ok) return null;
    const ctx = (await ctxRes.json()) as {
      account_status?: string;
      roles?: unknown;
      full_name?: unknown;
      course_ids?: unknown;
    } | null;

    if (!ctx || ctx.account_status !== 'active' || !Array.isArray(ctx.roles)) {
      return null;
    }
    const roles = ctx.roles.filter((r): r is string => typeof r === 'string');
    if (!roles.includes('SUPER_ADMIN') && !roles.includes('COLLEGE_ADMIN')) {
      return null;
    }

    const courseIds = Array.isArray(ctx.course_ids)
      ? ctx.course_ids
          .filter((cid): cid is string | number => typeof cid === 'string' || typeof cid === 'number')
          .map(String)
      : [];

    const fullName =
      typeof ctx.full_name === 'string' && ctx.full_name.trim()
        ? ctx.full_name.trim()
        : 'Administrator';

    return {
      token,
      supabaseUrl: url,
      publicKey,
      userId: authUser.id,
      fullName,
      roles,
      courseIds,
    };
  } catch {
    return null;
  }
}

async function fetchAsCaller<T>(
  caller: VerifiedAdminCaller,
  restPath: string
): Promise<T[] | null> {
  const res = await fetch(`${caller.supabaseUrl}/rest/v1/${restPath}`, {
    method: 'GET',
    headers: {
      apikey: caller.publicKey,
      Authorization: `Bearer ${caller.token}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) return null;
  const rows = (await res.json()) as unknown;
  return Array.isArray(rows) ? (rows as T[]) : null;
}

function formatExpiry(activationExpiresAt: string | null): string {
  if (!activationExpiresAt) return '72 hours';
  const targetMs = new Date(activationExpiresAt).getTime();
  if (!Number.isFinite(targetMs)) return '72 hours';
  const remainingHours = Math.ceil((targetMs - Date.now()) / 3_600_000);
  if (remainingHours <= 0) return 'expired';
  if (remainingHours === 1) return '1 hour';
  return `${remainingHours} hours`;
}

export function registerEmailRoutes(app: Express): void {
  const checkRateLimit = createRateLimiter();

  app.post('/api/email/otp', async (req: Request, res: Response) => {
    try {
      if (!isAllowedOriginRequest(req)) {
        res.status(403).json({
          sent: false,
          message: 'Origin not allowed.',
        });
        return;
      }

      const caller = await verifyAdminCaller(req);
      if (!caller) {
        res.status(403).json({
          sent: false,
          message: 'Only active Super Admin or College Admin users can access this endpoint.',
        });
        return;
      }

      res.status(410).json({
        sent: false,
        message: 'Use the activation flow',
      });
    } catch {
      console.error('[server] code=OTP_ROUTE_ERROR');
      res.status(410).json({
        sent: false,
        message: 'Use the activation flow',
      });
    }
  });

  app.post('/api/email/activation-otp', async (req: Request, res: Response) => {
    try {
      if (!isAllowedOriginRequest(req)) {
        res.status(403).json({
          sent: false,
          message: 'Origin not allowed.',
        });
        return;
      }

      const ip = req.ip || 'unknown';
      const parsed = activationOtpEmailRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          sent: false,
          message: 'Invalid activation OTP email payload.',
        });
        return;
      }

      const emailLower = parsed.data.email.toLowerCase();
      if (
        !checkRateLimit(`act-otp-mail:${emailLower}`, 10, RATE_WINDOW_MS) ||
        !checkRateLimit(`act-otp-ip:${ip}`, 30, RATE_WINDOW_MS)
      ) {
        res.status(429).json({
          sent: false,
          message: 'Too many OTP email requests. Please wait before trying again.',
        });
        return;
      }

      const result = await sendOtpEmail(emailLower, {
        code: parsed.data.code,
        minutes: parsed.data.minutes,
      });
      res.status(200).json(result);
    } catch {
      console.error('[server] code=ACTIVATION_OTP_EMAIL_ERROR');
      res.status(200).json({
        sent: false,
        message: 'OTP email could not be sent right now.',
      });
    }
  });

  app.post('/api/email/faculty-invite', async (req: Request, res: Response) => {
    try {
      if (!isAllowedOriginRequest(req)) {
        res.status(403).json({
          sent: false,
          message: 'Origin not allowed.',
        });
        return;
      }

      const caller = await verifyAdminCaller(req);
      if (!caller) {
        res.status(403).json({
          sent: false,
          message: 'Only active Super Admin or College Admin users can send invite emails.',
        });
        return;
      }

      const ip = req.ip || 'unknown';
      if (
        !checkRateLimit(`invite-admin:${caller.userId}`, INVITE_ADMIN_LIMIT, RATE_WINDOW_MS) ||
        !checkRateLimit(`invite-ip:${ip}`, INVITE_IP_LIMIT, RATE_WINDOW_MS)
      ) {
        res.status(429).json({
          sent: false,
          message: 'Too many invite email requests. Please wait before trying again.',
        });
        return;
      }

      const appPublicUrl = getConfiguredAppPublicUrl();
      if (!appPublicUrl) {
        console.error('[server] code=APP_PUBLIC_URL_MISSING');
        res.status(503).json({
          sent: false,
          message: 'APP_PUBLIC_URL is not configured on the server.',
        });
        return;
      }

      const parsed = inviteEmailRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          sent: false,
          message: 'Invalid invite email payload.',
        });
        return;
      }

      const { userId, temporaryPassword } = parsed.data;
      const encodedUserId = encodeURIComponent(userId);

      const profiles = await fetchAsCaller<TargetProfileRow>(
        caller,
        `profiles?id=eq.${encodedUserId}&select=id,full_name,email,username,account_status,activation_expires_at`
      );
      const target = profiles?.[0];
      if (!target || !target.email || !target.username) {
        res.status(403).json({
          sent: false,
          message: 'Target user is not visible or cannot be invited by your account.',
        });
        return;
      }

      if (target.account_status !== 'invited') {
        res.status(409).json({
          sent: false,
          message: 'Invite emails can only be sent for accounts with status invited.',
        });
        return;
      }

      const [roleRows, scopeRows] = await Promise.all([
        fetchAsCaller<TargetRoleRow>(
          caller,
          `user_roles?user_id=eq.${encodedUserId}&select=role_code`
        ),
        fetchAsCaller<TargetScopeRow>(
          caller,
          `user_data_scopes?user_id=eq.${encodedUserId}&scope_type=eq.course&is_active=eq.true&select=course_id,scope_label`
        ),
      ]);

      if (!roleRows || !scopeRows) {
        res.status(403).json({
          sent: false,
          message: 'Unable to verify target user roles and course scope.',
        });
        return;
      }

      const targetCourseIds = scopeRows
        .map((s) => s.course_id)
        .filter((cid): cid is string | number => cid !== null && cid !== undefined)
        .map(String);

      const callerIsSuperAdmin = caller.roles.includes('SUPER_ADMIN');
      if (!callerIsSuperAdmin) {
        const callerCourseSet = new Set(caller.courseIds);
        const allInCallerCourse =
          targetCourseIds.length > 0 &&
          callerCourseSet.size > 0 &&
          targetCourseIds.every((cid) => callerCourseSet.has(cid));
        if (!allInCallerCourse) {
          res.status(403).json({
            sent: false,
            message: 'College Admins can only send invite emails for users in their own course.',
          });
          return;
        }
      }

      const roleCodes = roleRows
        .map((r) => r.role_code)
        .filter((code): code is string => typeof code === 'string' && code.length > 0);
      const roleLabels = roleCodes.map((code) => ROLE_LABELS[code] ?? code).join(', ') || 'Faculty';

      const missingLabelCourseIds = scopeRows
        .filter((s) => !s.scope_label && s.course_id !== null && s.course_id !== undefined)
        .map((s) => String(s.course_id));

      const courseLabelMap = new Map<string, string>();
      if (missingLabelCourseIds.length > 0) {
        const safeFilter = missingLabelCourseIds
          .filter((id) => /^[A-Za-z0-9-]+$/.test(id))
          .join(',');
        if (safeFilter) {
          const courses = await fetchAsCaller<CourseRow>(
            caller,
            `courses?id=in.(${safeFilter})&select=id,course_code,course_name`
          );
          for (const course of courses ?? []) {
            const label = [course.course_code, course.course_name].filter(Boolean).join(' — ');
            if (label) {
              courseLabelMap.set(String(course.id), label);
            }
          }
        }
      }

      const courseLabels = scopeRows
        .map((s) => {
          if (s.scope_label && s.scope_label.trim()) return s.scope_label.trim();
          if (s.course_id !== null && s.course_id !== undefined) {
            return courseLabelMap.get(String(s.course_id)) ?? '';
          }
          return '';
        })
        .filter(Boolean)
        .join(', ');

      const roleAndCourse = courseLabels ? `${roleLabels} — ${courseLabels}` : roleLabels;
      const activationLink = `${appPublicUrl}/#/activate`;
      const expiry = formatExpiry(target.activation_expires_at);

      const result = await sendFacultyInviteEmail(target.email, {
        name: target.full_name?.trim() || target.username,
        createdBy: caller.fullName,
        roleAndCourse,
        username: target.username,
        temporaryPassword,
        activationLink,
        expiry,
      });

      res.status(200).json(result);
    } catch {
      console.error('[server] code=FACULTY_INVITE_ERROR');
      res.status(200).json({
        sent: false,
        message: 'Email could not be sent right now. The user account was still created.',
      });
    }
  });
}

export function createEmailApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));
  registerEmailRoutes(app);
  return app;
}

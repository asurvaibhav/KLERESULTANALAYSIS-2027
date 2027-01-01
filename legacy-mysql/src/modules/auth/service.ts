import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { writeAuditLog } from '../../middleware/audit.js';
import { maskEmailAddress } from '../communications/email.service.js';
import { outboxService } from '../communications/outbox.service.js';
import { communicationsRepository } from '../communications/repository.js';
import { maskPhoneNumber } from '../communications/sms.service.js';
import { renderAccountLockedEmail } from '../communications/templates/account-locked.js';
import { renderLoginOtpEmail, renderLoginOtpSms } from '../communications/templates/login-otp.js';
import { renderPasswordChangedEmail } from '../communications/templates/password-changed.js';
import {
  renderPasswordResetOtpEmail,
  renderPasswordResetOtpSms,
} from '../communications/templates/password-reset-otp.js';
import { loginEventsRepository } from '../loginEvents/repository.js';
import { notificationsService } from '../notifications/service.js';
import { AppError } from '../../utils/response.js';
import {
  generateOtpCode,
  hmacOtp,
  normalizeIndianPhone,
  sha256Hex,
  verifyOtpHmac,
} from '../../utils/security.js';
import { authRepository, type DbUserRow } from './repository.js';

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

const DUMMY_BCRYPT_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKxGhu5hQ4xZ7T5v8Y5L8Q5N6d9L4P2yQ8n6.';

async function issueSessionBundle(user: DbUserRow, meta: RequestMeta) {
  const { roles, permissions, scopes } =
    await authRepository.findEffectiveRolesPermissionsAndScopes(user.id);
  await authRepository.clearFailureAndTouchLogin(user.id);

  const accessPayload = {
    tokenType: 'ACCESS',
    userId: user.id,
    collegeId: user.college_id,
    username: user.username,
    fullName: user.full_name,
    roles,
    permissions,
    scopes,
  };

  const accessToken = jwt.sign(accessPayload, env.jwt.accessSecret, {
    expiresIn: env.jwt.accessExpiresIn as jwt.SignOptions['expiresIn'],
  });
  const refreshRaw = crypto.randomBytes(48).toString('hex');
  const refreshHash = sha256Hex(refreshRaw);
  const refreshExpires = new Date(
    Date.now() + env.jwt.refreshTtlDays * 24 * 60 * 60 * 1000
  );
  await authRepository.insertRefreshToken({
    userId: user.id,
    tokenHash: refreshHash,
    expiresAt: refreshExpires,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  await writeAuditLog({
    actorUserId: user.id,
    actorName: user.full_name,
    actorRole: roles[0] ?? 'FACULTY',
    actionCode: 'USER_LOGIN',
    entityName: 'users',
    entityRecordId: `USR-${user.id}`,
    source: 'API',
    remarks: 'User signed in',
  });

  return {
    accessToken,
    refreshToken: refreshRaw,
    user: {
      id: user.id,
      collegeId: user.college_id ?? null,
      username: user.username,
      email: user.email,
      phone: user.phone ?? undefined,
      fullName: user.full_name,
      designation: user.designation,
      department: user.department,
      employeeCode: user.employee_code,
      accountStatus: 'active' as const,
      mustChangePassword: Boolean(user.must_change_password),
      createdVia: user.created_via,
      roles,
      permissions,
      scopes,
      lastLoginAt: new Date().toISOString(),
    },
  };
}

async function checkRepeatedFailedLogins(
  user: DbUserRow | null,
  identifier: string,
  meta: RequestMeta
) {
  const counts = await loginEventsRepository.countRecentFailures({
    userId: user?.id ?? null,
    identifier,
    ipAddress: meta.ipAddress,
    windowMinutes: 15,
  });
  if (counts.accountFailures >= 10 || counts.ipFailures >= 10) {
    const rolesInfo = user
      ? await authRepository.findEffectiveRolesPermissionsAndScopes(user.id)
      : { roles: [] as string[] };
    await notificationsService.notifyAdmins({
      collegeId: user?.college_id ?? null,
      affectedUserIsCollegeAdmin: rolesInfo.roles.includes('COLLEGE_ADMIN'),
      targetUserId: user?.id ?? null,
      type: 'repeated_failed_logins',
      severity: 'warning',
      title: user
        ? `Repeated failed sign-ins for ${user.full_name}`
        : `Repeated failed sign-ins from ${meta.ipAddress ?? 'unknown IP'}`,
      description: `${Math.max(counts.accountFailures, counts.ipFailures)} failed attempts detected in the last 15 minutes.`,
      entityType: 'login_event',
      entityId: String(user?.id ?? meta.ipAddress ?? identifier),
      route: '/audit?tab=signins',
    });
  }
}

export const authService = {
  async signup(
    payload: {
      fullName: string;
      email: string;
      phone: string;
      employeeCode: string;
      role: 'COLLEGE_ADMIN' | 'SUPER_ADMIN';
      collegeId?: number;
      courseId?: number;
      password: string;
    },
    meta: RequestMeta
  ) {
    if (!env.allowPublicSignup) {
      throw new AppError(404, 'NOT_FOUND', 'Public registration is disabled.');
    }
    const phone = normalizeIndianPhone(payload.phone);
    if (!phone) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Valid 10-digit Indian mobile number is required.');
    }
    if (payload.role === 'COLLEGE_ADMIN' && !payload.courseId) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Please select a course for the College Admin account.'
      );
    }
    if (payload.role === 'SUPER_ADMIN' && payload.courseId) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'A Super Admin cannot be restricted to a course scope.'
      );
    }
    let courseLabel: string | undefined;
    if (payload.role === 'COLLEGE_ADMIN' && payload.courseId) {
      const course = await authRepository.findActiveCourseById(payload.courseId);
      if (!course) {
        throw new AppError(
          422,
          'VALIDATION_ERROR',
          'Selected course is invalid or inactive.'
        );
      }
      courseLabel = `${course.course_code} - ${course.course_name}`;
    }

    const dup = await authRepository.findDuplicateSignup(payload.email, phone);
    if (dup) {
      throw new AppError(409, 'DUPLICATE_USER', 'An account with this email or mobile number already exists.');
    }

    const passwordHash = await bcrypt.hash(payload.password, 12);
    const userId = await authRepository.createSelfSignupUser({
      collegeId: payload.role === 'SUPER_ADMIN' ? null : (payload.collegeId ?? 1),
      fullName: payload.fullName.trim(),
      email: payload.email.trim(),
      phone,
      employeeCode: payload.employeeCode.trim(),
      roleCode: payload.role,
      courseId: payload.role === 'COLLEGE_ADMIN' ? payload.courseId : undefined,
      courseLabel,
      passwordHash,
    });
    const user = await authRepository.findById(userId);
    if (!user) throw new AppError(500, 'USER_CREATE_FAILED', 'Account creation failed.');

    await loginEventsRepository.insert({
      collegeId: user.college_id,
      userId: user.id,
      identifierAttempted: user.email,
      eventType: 'LOGIN_SUCCESS',
      method: 'PASSWORD',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const bundle = await issueSessionBundle(user, meta);
    return { status: 'OK' as const, ...bundle };
  },

  async login(identifier: string, password: string, meta: RequestMeta) {
    const user = await authRepository.findByIdentifier(identifier);
    if (!user) {
      // Equalize timing slightly and never reveal existence
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      await loginEventsRepository.insert({
        collegeId: null,
        userId: null,
        identifierAttempted: identifier,
        eventType: 'LOGIN_FAILURE',
        method: 'PASSWORD',
        failureReason: 'UNKNOWN_USER',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      await checkRepeatedFailedLogins(null, identifier, meta);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email, mobile number, or password.');
    }

    if (user.account_status === 'inactive') {
      await loginEventsRepository.insert({
        collegeId: user.college_id,
        userId: user.id,
        identifierAttempted: identifier,
        eventType: 'LOGIN_FAILURE',
        method: 'PASSWORD',
        failureReason: 'ACCOUNT_INACTIVE',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        'ACCOUNT_INACTIVE',
        'Your account is deactivated. Please contact your College Admin.'
      );
    }

    const lockUntilMs = user.locked_until ? new Date(user.locked_until).getTime() : 0;
    if (lockUntilMs > Date.now()) {
      await loginEventsRepository.insert({
        collegeId: user.college_id,
        userId: user.id,
        identifierAttempted: identifier,
        eventType: 'LOGIN_FAILURE',
        method: 'PASSWORD',
        failureReason: 'ACCOUNT_LOCKED',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      const retryAfterSec = Math.max(1, Math.ceil((lockUntilMs - Date.now()) / 1000));
      throw new AppError(
        423,
        'ACCOUNT_LOCKED',
        `Account temporarily locked due to repeated failed attempts. Try again in ${Math.ceil(retryAfterSec / 60)} minute(s).`
      );
    }

    const passwordOk = await bcrypt.compare(password, user.password_hash);
    if (!passwordOk) {
      const nextCount = Number(user.failed_login_count ?? 0) + 1;
      const shouldLock = nextCount >= env.security.loginMaxFailures;
      const nextLockUntil = shouldLock
        ? new Date(Date.now() + env.security.loginLockMinutes * 60 * 1000)
        : null;
      await authRepository.recordFailedAttempt(user.id, nextCount, nextLockUntil);

      await loginEventsRepository.insert({
        collegeId: user.college_id,
        userId: user.id,
        identifierAttempted: identifier,
        eventType: 'LOGIN_FAILURE',
        method: 'PASSWORD',
        failureReason: 'WRONG_PASSWORD',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      if (shouldLock) {
        await loginEventsRepository.insert({
          collegeId: user.college_id,
          userId: user.id,
          identifierAttempted: identifier,
          eventType: 'ACCOUNT_LOCKED',
          method: 'SYSTEM',
          failureReason: 'ACCOUNT_LOCKED',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        const rendered = renderAccountLockedEmail({
          fullName: user.full_name,
          lockMinutes: env.security.loginLockMinutes,
          loginUrl: `${env.appPublicUrl}/login`,
        });
        const rolesInfo = await authRepository.findEffectiveRolesPermissionsAndScopes(user.id);
        await outboxService.sendEmailWithOutbox({
          collegeId: user.college_id,
          userId: user.id,
          userName: user.full_name,
          affectedUserIsCollegeAdmin: rolesInfo.roles.includes('COLLEGE_ADMIN'),
          to: user.email,
          templateCode: 'account-locked',
          notificationType: 'ACCOUNT_LOCKED',
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
        });
        await notificationsService.notifyAdmins({
          collegeId: user.college_id,
          affectedUserIsCollegeAdmin: rolesInfo.roles.includes('COLLEGE_ADMIN'),
          targetUserId: user.id,
          type: 'account_locked',
          severity: 'error',
          title: `Account locked: ${user.full_name}`,
          description: `${user.full_name} (${user.email}) was locked after ${env.security.loginMaxFailures} consecutive failed sign-in attempts.`,
          entityType: 'user',
          entityId: String(user.id),
          route: `/users?highlightUserId=${user.id}`,
        });
      }

      await checkRepeatedFailedLogins(user, identifier, meta);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email, mobile number, or password.');
    }

    // Password is valid
    await authRepository.clearFailureAndTouchLogin(user.id);

    if (user.account_status === 'invited' || Boolean(user.must_change_password)) {
      const changePasswordToken = jwt.sign(
        { tokenType: 'FORCE_PASSWORD_CHANGE', userId: user.id },
        env.jwt.accessSecret,
        { expiresIn: '10m' }
      );
      return {
        status: 'PASSWORD_CHANGE_REQUIRED' as const,
        changePasswordToken,
        user: {
          id: user.id,
          fullName: user.full_name,
          email: user.email,
        },
      };
    }

    const requireOtp = await communicationsRepository.getSecuritySettings(user.college_id ?? 1);
    if (requireOtp) {
      await authRepository.invalidatePriorOtpChallenges(user.id, 'LOGIN');
      const code = generateOtpCode();
      const expiresAt = new Date(Date.now() + env.security.otpTtlMin * 60 * 1000);
      const maskedDestination = maskEmailAddress(user.email);
      const challengeId = await authRepository.createOtpChallenge({
        userId: user.id,
        purpose: 'LOGIN',
        channel: 'EMAIL',
        destinationMasked: maskedDestination,
        expiresAt,
        maxAttempts: env.security.otpMaxAttempts,
        ipAddress: meta.ipAddress,
      });
      await authRepository.updateOtpChallengeHash(
        challengeId,
        hmacOtp(challengeId, code)
      );

      const emailRendered = renderLoginOtpEmail({
        fullName: user.full_name,
        code,
        minutes: env.security.otpTtlMin,
      });
      await outboxService.sendEmailWithOutbox({
        collegeId: user.college_id,
        userId: user.id,
        userName: user.full_name,
        to: user.email,
        templateCode: 'login-otp',
        notificationType: 'LOGIN_OTP',
        subject: emailRendered.subject,
        text: emailRendered.text,
        html: emailRendered.html,
      });

      await loginEventsRepository.insert({
        collegeId: user.college_id,
        userId: user.id,
        identifierAttempted: identifier,
        eventType: 'OTP_SENT',
        method: 'OTP_EMAIL',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return {
        status: 'OTP_REQUIRED' as const,
        challengeId,
        channel: 'EMAIL' as const,
        maskedDestination,
        expiresInSec: env.security.otpTtlMin * 60,
        resendCooldownSec: env.security.otpResendCooldownSec,
        attemptsRemaining: env.security.otpMaxAttempts,
      };
    }

    await loginEventsRepository.insert({
      collegeId: user.college_id,
      userId: user.id,
      identifierAttempted: identifier,
      eventType: 'LOGIN_SUCCESS',
      method: 'PASSWORD',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const bundle = await issueSessionBundle(user, meta);
    return { status: 'OK' as const, ...bundle };
  },

  async verifyLoginOtp(challengeId: number, code: string, meta: RequestMeta) {
    const challenge = await authRepository.findOtpChallengeById(challengeId);
    if (
      !challenge ||
      challenge.purpose !== 'LOGIN' ||
      challenge.consumed_at !== null ||
      !challenge.user_id
    ) {
      throw new AppError(400, 'OTP_INVALID', 'Verification challenge is invalid or expired.');
    }

    const user = await authRepository.findById(challenge.user_id);
    if (!user || user.account_status !== 'active') {
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active.');
    }

    const method = challenge.channel === 'SMS' ? 'OTP_SMS' : 'OTP_EMAIL';
    if (new Date(challenge.expires_at).getTime() <= Date.now()) {
      await loginEventsRepository.insert({
        collegeId: user.college_id,
        userId: user.id,
        identifierAttempted: user.email,
        eventType: 'OTP_FAILED',
        method,
        failureReason: 'OTP_EXPIRED',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(400, 'OTP_EXPIRED', 'Verification code has expired. Request a new code.');
    }

    if (challenge.attempts >= challenge.max_attempts) {
      throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Maximum verification attempts exceeded.');
    }

    const matched = verifyOtpHmac(challenge.id, code, challenge.code_hash);
    if (!matched) {
      const nextAttempts = challenge.attempts + 1;
      const exhausted = nextAttempts >= challenge.max_attempts;
      await authRepository.incrementOtpAttempt(challenge.id, exhausted);
      await loginEventsRepository.insert({
        collegeId: user.college_id,
        userId: user.id,
        identifierAttempted: user.email,
        eventType: 'OTP_FAILED',
        method,
        failureReason: exhausted ? 'TOO_MANY_ATTEMPTS' : 'OTP_INVALID',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      await checkRepeatedFailedLogins(user, user.email, meta);
      const remaining = Math.max(0, challenge.max_attempts - nextAttempts);
      throw new AppError(
        400,
        exhausted ? 'TOO_MANY_ATTEMPTS' : 'OTP_INVALID',
        exhausted
          ? 'Too many incorrect codes. Sign in again to get a new verification code.'
          : `Incorrect verification code. ${remaining} attempt(s) remaining.`
      );
    }

    await authRepository.consumeOtpChallenge(challenge.id);
    await loginEventsRepository.insert({
      collegeId: user.college_id,
      userId: user.id,
      identifierAttempted: user.email,
      eventType: 'OTP_VERIFIED',
      method,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    await loginEventsRepository.insert({
      collegeId: user.college_id,
      userId: user.id,
      identifierAttempted: user.email,
      eventType: 'LOGIN_SUCCESS',
      method,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const bundle = await issueSessionBundle(user, meta);
    return { status: 'OK' as const, ...bundle };
  },

  async resendOtp(challengeId: number, meta: RequestMeta) {
    const challenge = await authRepository.findOtpChallengeById(challengeId);
    if (!challenge || challenge.consumed_at !== null || !challenge.user_id) {
      throw new AppError(400, 'OTP_INVALID', 'Verification challenge is invalid or expired.');
    }

    const elapsedSec = Math.floor(
      (Date.now() - new Date(challenge.last_sent_at).getTime()) / 1000
    );
    if (elapsedSec < env.security.otpResendCooldownSec) {
      const waitSec = env.security.otpResendCooldownSec - elapsedSec;
      throw new AppError(
        429,
        'OTP_COOLDOWN',
        `Please wait ${waitSec} seconds before requesting another code.`
      );
    }

    const recentSends = await authRepository.countRecentOtpSends(
      challenge.user_id,
      challenge.purpose
    );
    if (recentSends >= env.security.otpMaxSendsPerHour) {
      throw new AppError(
        429,
        'OTP_RATE_LIMIT',
        'Hourly limit for verification codes reached. Try again later.'
      );
    }

    const user = await authRepository.findById(challenge.user_id);
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    }

    const code = generateOtpCode();
    const expiresAt = new Date(Date.now() + env.security.otpTtlMin * 60 * 1000);
    await authRepository.updateOtpChallengeHash(
      challenge.id,
      hmacOtp(challenge.id, code),
      expiresAt,
      true
    );

    if (challenge.channel === 'SMS' && user.phone) {
      const text =
        challenge.purpose === 'LOGIN'
          ? renderLoginOtpSms({ code, minutes: env.security.otpTtlMin })
          : renderPasswordResetOtpSms({ code, minutes: env.security.otpTtlMin });
      await outboxService.sendSmsWithOutbox({
        collegeId: user.college_id,
        userId: user.id,
        userName: user.full_name,
        to: user.phone,
        templateCode: challenge.purpose === 'LOGIN' ? 'login-otp' : 'password-reset-otp',
        notificationType: challenge.purpose === 'LOGIN' ? 'LOGIN_OTP' : 'PASSWORD_RESET',
        variables: { code, minutes: env.security.otpTtlMin },
        text,
      });
    } else {
      const rendered =
        challenge.purpose === 'LOGIN'
          ? renderLoginOtpEmail({
              fullName: user.full_name,
              code,
              minutes: env.security.otpTtlMin,
            })
          : renderPasswordResetOtpEmail({
              fullName: user.full_name,
              code,
              minutes: env.security.otpTtlMin,
            });
      await outboxService.sendEmailWithOutbox({
        collegeId: user.college_id,
        userId: user.id,
        userName: user.full_name,
        to: user.email,
        templateCode: challenge.purpose === 'LOGIN' ? 'login-otp' : 'password-reset-otp',
        notificationType: challenge.purpose === 'LOGIN' ? 'LOGIN_OTP' : 'PASSWORD_RESET',
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });
    }

    await loginEventsRepository.insert({
      collegeId: user.college_id,
      userId: user.id,
      identifierAttempted: user.email,
      eventType: 'OTP_SENT',
      method: challenge.channel === 'SMS' ? 'OTP_SMS' : 'OTP_EMAIL',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      challengeId: challenge.id,
      channel: challenge.channel,
      maskedDestination: challenge.destination_masked,
      resendCooldownSec: env.security.otpResendCooldownSec,
      attemptsRemaining: challenge.max_attempts,
    };
  },

  async activateRequestOtp(mobileInput: string, meta: RequestMeta) {
    const normalizedMobile = normalizeIndianPhone(mobileInput);
    if (!normalizedMobile) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Valid 10-digit Indian mobile number is required.');
    }
    const user = await authRepository.findInvitedUserByPhone(normalizedMobile);
    if (!user) {
      return {
        challengeId: 0,
        channel: 'SMS' as const,
        maskedDestination: maskPhoneNumber(normalizedMobile),
        expiresInSec: env.security.otpTtlMin * 60,
        resendCooldownSec: env.security.otpResendCooldownSec,
        attemptsRemaining: env.security.otpMaxAttempts,
      };
    }

    if (user.activation_expires_at && new Date(user.activation_expires_at).getTime() <= Date.now()) {
      throw new AppError(400, 'ACTIVATION_EXPIRED', 'Account activation validity window has expired. Contact your administrator.');
    }

    await authRepository.invalidatePriorOtpChallenges(user.id, 'ACTIVATION');
    const code = generateOtpCode();
    const expiresAt = new Date(Date.now() + env.security.otpTtlMin * 60 * 1000);
    const maskedDestination = maskPhoneNumber(user.phone!);

    const challengeId = await authRepository.createOtpChallenge({
      userId: user.id,
      purpose: 'ACTIVATION',
      channel: 'SMS',
      destinationMasked: maskedDestination,
      expiresAt,
      maxAttempts: env.security.otpMaxAttempts,
      ipAddress: meta.ipAddress,
    });
    await authRepository.updateOtpChallengeHash(
      challengeId,
      hmacOtp(challengeId, code)
    );

    const smsText = `KLE College Result System: Your account activation OTP is ${code}. Valid for ${env.security.otpTtlMin} minutes.`;
    await outboxService.sendSmsWithOutbox({
      collegeId: user.college_id,
      userId: user.id,
      userName: user.full_name,
      to: user.phone!,
      templateCode: 'login-otp',
      notificationType: 'ACTIVATION_OTP',
      variables: { code, minutes: env.security.otpTtlMin },
      text: smsText,
    });

    await loginEventsRepository.insert({
      collegeId: user.college_id,
      userId: user.id,
      identifierAttempted: user.phone!,
      eventType: 'OTP_SENT',
      method: 'OTP_SMS',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      challengeId,
      channel: 'SMS' as const,
      maskedDestination,
      expiresInSec: env.security.otpTtlMin * 60,
      resendCooldownSec: env.security.otpResendCooldownSec,
      attemptsRemaining: env.security.otpMaxAttempts,
    };
  },

  async activateVerifyOtp(challengeId: number, code: string, meta: RequestMeta) {
    const challenge = await authRepository.findOtpChallengeById(challengeId);
    if (
      !challenge ||
      challenge.purpose !== 'ACTIVATION' ||
      challenge.consumed_at !== null ||
      !challenge.user_id
    ) {
      throw new AppError(400, 'OTP_INVALID', 'Activation verification challenge is invalid or expired.');
    }

    const user = await authRepository.findById(challenge.user_id);
    if (!user || user.account_status !== 'invited') {
      throw new AppError(400, 'ACCOUNT_INVALID', 'Account is not pending activation.');
    }

    if (new Date(challenge.expires_at).getTime() <= Date.now()) {
      throw new AppError(400, 'OTP_EXPIRED', 'Verification code has expired. Request a new code.');
    }

    if (challenge.attempts >= challenge.max_attempts) {
      throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Maximum verification attempts exceeded.');
    }

    const matched = verifyOtpHmac(challenge.id, code, challenge.code_hash);
    if (!matched) {
      const nextAttempts = challenge.attempts + 1;
      const exhausted = nextAttempts >= challenge.max_attempts;
      await authRepository.incrementOtpAttempt(challenge.id, exhausted);
      const remaining = Math.max(0, challenge.max_attempts - nextAttempts);
      throw new AppError(
        400,
        exhausted ? 'TOO_MANY_ATTEMPTS' : 'OTP_INVALID',
        exhausted
          ? 'Too many incorrect codes. Request a new OTP.'
          : `Incorrect verification code. ${remaining} attempt(s) remaining.`
      );
    }

    await authRepository.consumeOtpChallenge(challenge.id);

    const tokenRaw = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256Hex(tokenRaw);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await authRepository.insertOnboardingToken({
      userId: user.id,
      tokenHash,
      purpose: 'ACTIVATION_SESSION',
      expiresAt,
    });

    return {
      verificationToken: tokenRaw,
      expiresInSec: 900,
      email: user.email,
    };
  },

  async activateComplete(
    params: {
      email: string;
      tempPassword: string;
      newPassword: string;
      verificationToken: string;
    },
    meta: RequestMeta
  ) {
    const tokenHash = sha256Hex(params.verificationToken);
    const tokenRow = await authRepository.findTokenByHash(tokenHash, 'ACTIVATION_SESSION');
    if (
      !tokenRow ||
      tokenRow.used_at !== null ||
      tokenRow.revoked_at !== null ||
      new Date(tokenRow.expires_at).getTime() <= Date.now()
    ) {
      throw new AppError(400, 'INVALID_VERIFICATION_TOKEN', 'Activation verification session expired or invalid. Please verify mobile OTP again.');
    }

    const user = await authRepository.findById(tokenRow.user_id);
    if (!user || user.account_status !== 'invited') {
      throw new AppError(400, 'ACCOUNT_INVALID', 'Account is not pending activation.');
    }

    if (user.email.toLowerCase() !== params.email.trim().toLowerCase()) {
      throw new AppError(400, 'EMAIL_MISMATCH', 'Email does not match this activation session.');
    }

    if (user.activation_expires_at && new Date(user.activation_expires_at).getTime() <= Date.now()) {
      throw new AppError(400, 'ACTIVATION_EXPIRED', 'Account activation validity window has expired.');
    }

    const tempPasswordOk = await bcrypt.compare(params.tempPassword, user.password_hash);
    if (!tempPasswordOk) {
      throw new AppError(400, 'INVALID_TEMP_PASSWORD', 'Temporary password from email is incorrect.');
    }

    const newPasswordHash = await bcrypt.hash(params.newPassword, 12);
    await authRepository.completePasswordAndRevokeTokens({
      userId: user.id,
      passwordHash: newPasswordHash,
      usedTokenId: tokenRow.id,
      revokeRefreshTokens: false,
    });

    await loginEventsRepository.insert({
      collegeId: user.college_id,
      userId: user.id,
      identifierAttempted: user.email,
      eventType: 'ACTIVATION_COMPLETED',
      method: 'OTP_SMS',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const refreshedUser = (await authRepository.findById(user.id)) ?? user;
    const bundle = await issueSessionBundle(refreshedUser, meta);
    return { status: 'OK' as const, ...bundle };
  },

  async setPassword(
    params: {
      authenticatedUserId?: number;
      changePasswordToken?: string;
      currentPassword?: string;
      newPassword: string;
    },
    meta: RequestMeta
  ) {
    let targetUserId = params.authenticatedUserId;
    if (!targetUserId && params.changePasswordToken) {
      try {
        const decoded = jwt.verify(
          params.changePasswordToken,
          env.jwt.accessSecret
        ) as { tokenType?: string; userId?: number };
        if (decoded.tokenType === 'FORCE_PASSWORD_CHANGE' && decoded.userId) {
          targetUserId = decoded.userId;
        }
      } catch {
        throw new AppError(401, 'INVALID_TOKEN', 'Password change session expired. Sign in again.');
      }
    }
    if (!targetUserId) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required to set password.');
    }

    const user = await authRepository.findById(targetUserId);
    if (!user || user.account_status === 'inactive') {
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active.');
    }

    if (params.authenticatedUserId && !user.must_change_password && params.currentPassword) {
      const ok = await bcrypt.compare(params.currentPassword, user.password_hash);
      if (!ok) {
        throw new AppError(400, 'INVALID_PASSWORD', 'Current password is incorrect.');
      }
    }

    const passwordHash = await bcrypt.hash(params.newPassword, 12);
    // Revoke all onboarding / activation codes so activation path can no longer be used
    await authRepository.completePasswordAndRevokeTokens({
      userId: user.id,
      passwordHash,
      revokeRefreshTokens: false,
    });

    await loginEventsRepository.insert({
      collegeId: user.college_id,
      userId: user.id,
      identifierAttempted: user.email,
      eventType: 'PASSWORD_CHANGED',
      method: 'PASSWORD',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const updatedUser = (await authRepository.findById(user.id)) ?? user;
    const bundle = await issueSessionBundle(updatedUser, meta);
    return { status: 'OK' as const, ...bundle };
  },

  async forgotPassword(
    identifier: string,
    channel: 'EMAIL' | 'SMS',
    meta: RequestMeta
  ) {
    const user = await authRepository.findByIdentifier(identifier);
    const trimmed = identifier.trim();
    const fakeMasked =
      channel === 'SMS'
        ? maskPhoneNumber(trimmed.includes('@') ? '+919800000000' : trimmed)
        : maskEmailAddress(trimmed.includes('@') ? trimmed : `${trimmed}@example.edu.in`);

    const genericResponse = (challengeId: number, maskedDestination: string) => ({
      challengeId,
      channel,
      maskedDestination,
      cooldownSec: env.security.otpResendCooldownSec,
      message: 'If a matching account exists, a verification code has been dispatched.',
    });

    if (!user || user.account_status === 'inactive') {
      return genericResponse(0, fakeMasked);
    }

    if (channel === 'SMS' && !user.phone) {
      return genericResponse(0, fakeMasked);
    }

    await authRepository.invalidatePriorOtpChallenges(user.id, 'PASSWORD_RESET');
    const code = generateOtpCode();
    const expiresAt = new Date(Date.now() + env.security.otpTtlMin * 60 * 1000);
    const maskedDestination =
      channel === 'SMS' ? maskPhoneNumber(user.phone!) : maskEmailAddress(user.email);

    const challengeId = await authRepository.createOtpChallenge({
      userId: user.id,
      purpose: 'PASSWORD_RESET',
      channel,
      destinationMasked: maskedDestination,
      expiresAt,
      maxAttempts: env.security.otpMaxAttempts,
      ipAddress: meta.ipAddress,
    });
    await authRepository.updateOtpChallengeHash(
      challengeId,
      hmacOtp(challengeId, code)
    );

    if (channel === 'SMS') {
      const text = renderPasswordResetOtpSms({ code, minutes: env.security.otpTtlMin });
      await outboxService.sendSmsWithOutbox({
        collegeId: user.college_id,
        userId: user.id,
        userName: user.full_name,
        to: user.phone!,
        templateCode: 'password-reset-otp',
        notificationType: 'PASSWORD_RESET',
        variables: { code, minutes: env.security.otpTtlMin },
        text,
      });
    } else {
      const rendered = renderPasswordResetOtpEmail({
        fullName: user.full_name,
        code,
        minutes: env.security.otpTtlMin,
      });
      await outboxService.sendEmailWithOutbox({
        collegeId: user.college_id,
        userId: user.id,
        userName: user.full_name,
        to: user.email,
        templateCode: 'password-reset-otp',
        notificationType: 'PASSWORD_RESET',
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });
    }

    await loginEventsRepository.insert({
      collegeId: user.college_id,
      userId: user.id,
      identifierAttempted: identifier,
      eventType: 'PASSWORD_RESET_REQUESTED',
      method: channel === 'SMS' ? 'OTP_SMS' : 'OTP_EMAIL',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return genericResponse(challengeId, maskedDestination);
  },

  async verifyForgotPasswordOtp(
    challengeId: number,
    code: string,
    meta: RequestMeta
  ) {
    if (challengeId <= 0) {
      throw new AppError(400, 'OTP_INVALID', 'Invalid or expired verification code.');
    }
    const challenge = await authRepository.findOtpChallengeById(challengeId);
    if (
      !challenge ||
      challenge.purpose !== 'PASSWORD_RESET' ||
      challenge.consumed_at !== null ||
      !challenge.user_id
    ) {
      throw new AppError(400, 'OTP_INVALID', 'Invalid or expired verification code.');
    }

    const method = challenge.channel === 'SMS' ? 'OTP_SMS' : 'OTP_EMAIL';
    if (new Date(challenge.expires_at).getTime() <= Date.now()) {
      await loginEventsRepository.insert({
        collegeId: null,
        userId: challenge.user_id,
        identifierAttempted: challenge.destination_masked,
        eventType: 'OTP_FAILED',
        method,
        failureReason: 'OTP_EXPIRED',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(400, 'OTP_EXPIRED', 'Verification code expired. Request a new code.');
    }

    if (challenge.attempts >= challenge.max_attempts) {
      throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Maximum verification attempts exceeded.');
    }

    const matched = verifyOtpHmac(challenge.id, code, challenge.code_hash);
    if (!matched) {
      const nextAttempts = challenge.attempts + 1;
      const exhausted = nextAttempts >= challenge.max_attempts;
      await authRepository.incrementOtpAttempt(challenge.id, exhausted);
      await loginEventsRepository.insert({
        collegeId: null,
        userId: challenge.user_id,
        identifierAttempted: challenge.destination_masked,
        eventType: 'OTP_FAILED',
        method,
        failureReason: exhausted ? 'TOO_MANY_ATTEMPTS' : 'OTP_INVALID',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      const remaining = Math.max(0, challenge.max_attempts - nextAttempts);
      throw new AppError(
        400,
        exhausted ? 'TOO_MANY_ATTEMPTS' : 'OTP_INVALID',
        exhausted
          ? 'Too many incorrect attempts. Request a new verification code.'
          : `Incorrect verification code. ${remaining} attempt(s) remaining.`
      );
    }

    await authRepository.consumeOtpChallenge(challenge.id);
    await loginEventsRepository.insert({
      collegeId: null,
      userId: challenge.user_id,
      identifierAttempted: challenge.destination_masked,
      eventType: 'OTP_VERIFIED',
      method,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const resetRaw = crypto.randomBytes(32).toString('hex');
    const resetHash = sha256Hex(resetRaw);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await authRepository.insertOnboardingToken({
      userId: challenge.user_id,
      tokenHash: resetHash,
      purpose: 'PASSWORD_RESET',
      expiresAt,
    });

    return { resetToken: resetRaw, expiresInSec: 600 };
  },

  async resetPassword(resetToken: string, newPassword: string, meta: RequestMeta) {
    const tokenHash = sha256Hex(resetToken);
    const tokenRow = await authRepository.findTokenByHash(tokenHash, 'PASSWORD_RESET');
    if (
      !tokenRow ||
      tokenRow.used_at !== null ||
      tokenRow.revoked_at !== null ||
      new Date(tokenRow.expires_at).getTime() <= Date.now()
    ) {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Password reset token is invalid or expired.');
    }

    const user = await authRepository.findById(tokenRow.user_id);
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    // Revoke ALL refresh tokens on reset + revoke old onboarding tokens
    await authRepository.completePasswordAndRevokeTokens({
      userId: user.id,
      passwordHash,
      usedTokenId: tokenRow.id,
      revokeRefreshTokens: true,
    });

    await loginEventsRepository.insert({
      collegeId: user.college_id,
      userId: user.id,
      identifierAttempted: user.email,
      eventType: 'PASSWORD_RESET_COMPLETED',
      method: 'SYSTEM',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const rendered = renderPasswordChangedEmail({
      fullName: user.full_name,
      changedAtIso: new Date().toISOString(),
      loginUrl: `${env.appPublicUrl}/login`,
    });
    const rolesInfo = await authRepository.findEffectiveRolesPermissionsAndScopes(user.id);
    await outboxService.sendEmailWithOutbox({
      collegeId: user.college_id,
      userId: user.id,
      userName: user.full_name,
      affectedUserIsCollegeAdmin: rolesInfo.roles.includes('COLLEGE_ADMIN'),
      to: user.email,
      templateCode: 'password-changed',
      notificationType: 'PASSWORD_CHANGED',
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });

    await notificationsService.notifyAdmins({
      collegeId: user.college_id,
      affectedUserIsCollegeAdmin: rolesInfo.roles.includes('COLLEGE_ADMIN'),
      targetUserId: user.id,
      type: 'password_reset_completed',
      severity: 'info',
      title: `Password reset completed: ${user.full_name}`,
      description: `${user.full_name} (${user.email}) completed a password reset and all prior sessions were signed out.`,
      entityType: 'user',
      entityId: String(user.id),
      route: `/audit?tab=signins`,
    });

    return { reset: true, message: 'Password updated. Please sign in with your new password.' };
  },

  async refresh(refreshTokenRaw: string | undefined, meta: RequestMeta) {
    if (!refreshTokenRaw) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session cookie missing.');
    }
    const oldHash = sha256Hex(refreshTokenRaw);
    const tokenRow = await authRepository.findRefreshToken(oldHash);
    if (
      !tokenRow ||
      tokenRow.revoked_at !== null ||
      new Date(tokenRow.expires_at).getTime() <= Date.now()
    ) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token expired or revoked.');
    }

    const user = await authRepository.findById(tokenRow.user_id);
    if (!user || user.account_status !== 'active') {
      throw new AppError(401, 'INVALID_SESSION', 'Account is no longer active.');
    }

    const { roles, permissions, scopes } =
      await authRepository.findEffectiveRolesPermissionsAndScopes(user.id);

    const accessToken = jwt.sign(
      {
        tokenType: 'ACCESS',
        userId: user.id,
        collegeId: user.college_id,
        username: user.username,
        fullName: user.full_name,
        roles,
        permissions,
        scopes,
      },
      env.jwt.accessSecret,
      { expiresIn: env.jwt.accessExpiresIn as jwt.SignOptions['expiresIn'] }
    );

    const newRefreshRaw = crypto.randomBytes(48).toString('hex');
    const newRefreshHash = sha256Hex(newRefreshRaw);
    const expiresAt = new Date(
      Date.now() + env.jwt.refreshTtlDays * 24 * 60 * 60 * 1000
    );
    await authRepository.rotateRefreshToken(tokenRow.id, newRefreshHash);
    await authRepository.insertRefreshToken({
      userId: user.id,
      tokenHash: newRefreshHash,
      expiresAt,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { accessToken, refreshToken: newRefreshRaw };
  },

  async logout(
    userId: number | undefined,
    refreshTokenRaw: string | undefined,
    meta: RequestMeta
  ) {
    if (refreshTokenRaw) {
      await authRepository.revokeRefreshTokenByHash(sha256Hex(refreshTokenRaw));
    }
    if (userId) {
      const user = await authRepository.findById(userId);
      await loginEventsRepository.insert({
        collegeId: user?.college_id ?? null,
        userId,
        identifierAttempted: user?.email ?? `user#${userId}`,
        eventType: 'LOGOUT',
        method: 'SYSTEM',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }
    return { message: 'Signed out successfully.' };
  },
};

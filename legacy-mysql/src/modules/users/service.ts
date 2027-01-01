import bcrypt from 'bcrypt';
import { env } from '../../config/env.js';
import { writeAuditLog } from '../../middleware/audit.js';
import {
  getAllowedCourseIds,
  getUserCourseIdsDb,
  validateRoleAndScopesServer,
  type FreshPrincipal,
} from '../../middleware/courseScope.js';
import { outboxService } from '../communications/outbox.service.js';
import {
  renderOnboardingEmail,
  renderOnboardingSms,
} from '../communications/templates/onboarding.js';
import { loginEventsRepository } from '../loginEvents/repository.js';
import { AppError } from '../../utils/response.js';
import {
  canCreateRole,
  generateTemporaryPassword,
  normalizeIndianPhone,
} from '../../utils/security.js';
import { usersRepository } from './repository.js';
import type { ResendCredentialsInput, UpsertUserInput } from './schema.js';

interface OneTimeRevealItem {
  temporaryPassword: string;
  username: string;
  expiresAt: number;
}

const oneTimeCredentialsStore = new Map<number, OneTimeRevealItem>();

function storeOneTimeCredentials(
  userId: number,
  temporaryPassword: string,
  username: string
) {
  oneTimeCredentialsStore.set(userId, {
    temporaryPassword,
    username,
    expiresAt: Date.now() + 15 * 60 * 1000,
  });
}

async function assertUserInScope(
  targetUserId: number,
  actor: FreshPrincipal,
  requireSingleCourseForMutation = false
) {
  const target = await usersRepository.findById(targetUserId);
  if (!target) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
  }
  const targetCourses = await getUserCourseIdsDb(target.id);
  const isSuperAdmin = actor.roles.includes('SUPER_ADMIN');
  if (!isSuperAdmin) {
    if (
      target.roles.includes('SUPER_ADMIN') ||
      (target.roles.includes('COLLEGE_ADMIN') && target.id !== actor.userId)
    ) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    }
    const allowed = getAllowedCourseIds(actor);
    if (
      allowed === 'ALL' ||
      allowed.length === 0 ||
      !targetCourses.some((cid) => allowed.includes(cid))
    ) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    }
    if (requireSingleCourseForMutation && targetCourses.length > 1) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Also assigned to another course. Only the Super Admin can change this user.'
      );
    }
  }
  return { target, targetCourses };
}

function resolveAuditCourseId(
  actor: FreshPrincipal,
  courseIds: number[]
): number | null {
  if (actor.roles.includes('COLLEGE_ADMIN')) {
    return actor.resolvedCourseIds[0] ?? courseIds[0] ?? null;
  }
  return courseIds.length === 1 ? courseIds[0] : courseIds[0] ?? null;
}

async function dispatchOnboardingMessages(params: {
  collegeId: number | null;
  userId: number;
  fullName: string;
  email: string;
  username: string;
  isCollegeAdmin: boolean;
  temporaryPassword: string;
  sendByEmail: boolean;
}) {
  const deliveries: Array<{
    channel: 'EMAIL' | 'SMS';
    logId: number;
    status: 'SENT' | 'RETRYING' | 'FAILED';
    error?: string;
  }> = [];

  const activateUrl = `${env.appPublicUrl}/activate`;
  const loginUrl = `${env.appPublicUrl}/login`;

  if (params.sendByEmail) {
    const emailRendered = renderOnboardingEmail({
      fullName: params.fullName,
      email: params.email,
      username: params.username,
      temporaryPassword: params.temporaryPassword,
      loginUrl,
      activateUrl,
      expiryHours: env.security.activationTtlHours,
    });
    const res = await outboxService.sendEmailWithOutbox({
      collegeId: params.collegeId,
      userId: params.userId,
      userName: params.fullName,
      affectedUserIsCollegeAdmin: params.isCollegeAdmin,
      to: params.email,
      templateCode: 'onboarding',
      notificationType: 'ONBOARDING_INVITE',
      subject: emailRendered.subject,
      text: emailRendered.text,
      html: emailRendered.html,
    });
    deliveries.push({
      channel: 'EMAIL',
      logId: res.logId,
      status: res.status,
      error: res.error,
    });
  }

  return deliveries;
}

export const usersService = {
  async list(actor: FreshPrincipal) {
    const all = await usersRepository.listUsers();
    if (actor.roles.includes('SUPER_ADMIN')) {
      return all;
    }
    const allowed = getAllowedCourseIds(actor);
    if (allowed !== 'ALL' && allowed.length === 0) {
      return [];
    }
    const allowedSet = new Set(allowed === 'ALL' ? [] : allowed);
    const filtered = [];
    for (const user of all) {
      if (user.roles.includes('SUPER_ADMIN')) continue;
      if (user.roles.includes('COLLEGE_ADMIN') && user.id !== actor.userId) continue;
      const userCourses = await getUserCourseIdsDb(user.id);
      if (userCourses.some((cid) => allowedSet.has(cid))) {
        filtered.push(user);
      }
    }
    return filtered;
  },

  async create(input: UpsertUserInput, actor: FreshPrincipal) {
    if (!canCreateRole(actor.roles, input.roles)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You do not have authority to create an account with one or more selected roles.'
      );
    }

    await validateRoleAndScopesServer(actor, input.roles, input.scopes);

    const collegeId = input.roles.includes('SUPER_ADMIN')
      ? null
      : (input.collegeId ?? actor.collegeId ?? 1);
    const normalizedPhone = normalizeIndianPhone(input.phone);
    if (!normalizedPhone) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Valid 10-digit Indian mobile number (+91) is required.'
      );
    }

    const dup = await usersRepository.findDuplicateGlobal(
      input.email,
      normalizedPhone
    );
    if (dup) {
      throw new AppError(
        409,
        'DUPLICATE_USER',
        'An account with this email or mobile number already exists.'
      );
    }

    const temporaryPassword = generateTemporaryPassword(12);
    const passwordHash = await bcrypt.hash(tempPasswordHashCheck(temporaryPassword), 12);
    const activationExpiresAt = new Date(
      Date.now() + env.security.activationTtlHours * 60 * 60 * 1000
    );

    const userId = await usersRepository.createInvitedUser({
      collegeId,
      input,
      normalizedPhone,
      passwordHash,
      activationExpiresAt,
    });

    const user = await usersRepository.findById(userId);
    if (!user) {
      throw new AppError(500, 'USER_CREATE_FAILED', 'Unable to load newly created user.');
    }

    storeOneTimeCredentials(userId, temporaryPassword, user.username);

    const deliveries = await dispatchOnboardingMessages({
      collegeId,
      userId,
      fullName: user.fullName,
      email: user.email,
      username: user.username,
      isCollegeAdmin: input.roles.includes('COLLEGE_ADMIN'),
      temporaryPassword,
      sendByEmail: input.sendByEmail,
    });

    const targetCourses = await getUserCourseIdsDb(userId);
    await writeAuditLog({
      actorUserId: actor.userId,
      actorName: actor.fullName,
      actorRole: actor.roles[0] ?? 'COLLEGE_ADMIN',
      actionCode: 'USER_CREATE',
      entityName: 'users',
      entityRecordId: `USR-${userId}`,
      courseId: resolveAuditCourseId(actor, targetCourses),
      newValueSnapshot: { email: user.email, roles: user.roles, status: user.accountStatus },
      source: actor.roles.includes('SUPER_ADMIN') ? 'API' : 'WEB_UI',
      remarks: `Created user ${user.fullName} (${user.roles.join(', ')})`,
    });

    return {
      user,
      deliveries,
      canRevealOnce: true,
    };
  },

  async update(userId: number, input: UpsertUserInput, actor: FreshPrincipal) {
    const { target: existing } = await assertUserInScope(userId, actor, true);
    if (!canCreateRole(actor.roles, input.roles) && !actor.roles.includes('SUPER_ADMIN')) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You do not have authority to assign one or more selected roles.'
      );
    }

    await validateRoleAndScopesServer(actor, input.roles, input.scopes);

    const normalizedPhone = normalizeIndianPhone(input.phone);
    if (!normalizedPhone) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Valid 10-digit Indian mobile number (+91) is required.'
      );
    }

    const dup = await usersRepository.findDuplicateGlobal(
      input.email,
      normalizedPhone,
      userId
    );
    if (dup) {
      throw new AppError(
        409,
        'DUPLICATE_USER',
        'Another account with this email or mobile number already exists.'
      );
    }

    const nextCollegeId = input.roles.includes('SUPER_ADMIN')
      ? null
      : (input.collegeId ?? existing.collegeId ?? 1);
    await usersRepository.updateUser(userId, input, normalizedPhone, nextCollegeId);
    const updated = await usersRepository.findById(userId);
    const updatedCourses = await getUserCourseIdsDb(userId);
    return {
      user: updated,
      deliveries: [],
      canRevealOnce: false,
      auditCourseId: resolveAuditCourseId(actor, updatedCourses),
    };
  },

  async revealCredentials(userId: number, actor: FreshPrincipal) {
    const { target, targetCourses } = await assertUserInScope(userId, actor, true);

    const entry = oneTimeCredentialsStore.get(userId);
    oneTimeCredentialsStore.delete(userId);
    if (!entry || entry.expiresAt < Date.now()) {
      throw new AppError(
        410,
        'CREDENTIALS_ALREADY_REVEALED',
        'One-time credentials have already been viewed or expired. Use Resend credentials to generate a new set.'
      );
    }

    await writeAuditLog({
      actorUserId: actor.userId,
      actorName: actor.fullName,
      actorRole: actor.roles[0] ?? 'COLLEGE_ADMIN',
      actionCode: 'CREDENTIALS_REVEALED',
      entityName: 'users',
      entityRecordId: `USR-${userId}`,
      courseId: resolveAuditCourseId(actor, targetCourses),
      source: 'API',
      remarks: `One-time onboarding credentials viewed by ${actor.fullName} for ${target.fullName}.`,
    });

    return {
      temporaryPassword: entry.temporaryPassword,
      username: entry.username,
    };
  },

  async resendCredentials(
    userId: number,
    options: ResendCredentialsInput,
    actor: FreshPrincipal
  ) {
    const { target, targetCourses } = await assertUserInScope(userId, actor, true);
    const isSuperAdmin = actor.roles.includes('SUPER_ADMIN');
    if (!canCreateRole(actor.roles, target.roles) && !isSuperAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to reset this user.');
    }

    const temporaryPassword = generateTemporaryPassword(12);
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    const activationExpiresAt = new Date(
      Date.now() + env.security.activationTtlHours * 60 * 60 * 1000
    );

    await usersRepository.replaceCredentialsAndTokens({
      userId,
      passwordHash,
      activationExpiresAt,
    });
    storeOneTimeCredentials(userId, temporaryPassword, target.username);

    const deliveries = await dispatchOnboardingMessages({
      collegeId: target.collegeId,
      userId,
      fullName: target.fullName,
      email: target.email,
      username: target.username,
      isCollegeAdmin: target.roles.includes('COLLEGE_ADMIN'),
      temporaryPassword,
      sendByEmail: options.sendByEmail,
    });

    await writeAuditLog({
      actorUserId: actor.userId,
      actorName: actor.fullName,
      actorRole: actor.roles[0] ?? 'COLLEGE_ADMIN',
      actionCode: 'CREDENTIALS_RESEND',
      entityName: 'users',
      entityRecordId: `USR-${userId}`,
      courseId: resolveAuditCourseId(actor, targetCourses),
      source: 'API',
      remarks: `Issued fresh onboarding credentials and revoked prior tokens for ${target.fullName}.`,
    });

    return {
      user: await usersRepository.findById(userId),
      deliveries,
      canRevealOnce: true,
    };
  },

  async toggleStatus(
    userId: number,
    status: 'invited' | 'active' | 'inactive' | 'locked',
    actor: FreshPrincipal
  ) {
    const { targetCourses } = await assertUserInScope(userId, actor, true);
    await usersRepository.updateStatus(userId, status);
    return {
      user: await usersRepository.findById(userId),
      auditCourseId: resolveAuditCourseId(actor, targetCourses),
    };
  },

  async unlock(
    userId: number,
    actor: FreshPrincipal,
    meta: { ipAddress: string | null; userAgent: string | null }
  ) {
    const { target, targetCourses } = await assertUserInScope(userId, actor, true);
    await usersRepository.unlockAccount(userId);
    await loginEventsRepository.insert({
      collegeId: target.collegeId,
      userId: target.id,
      identifierAttempted: target.email,
      eventType: 'ACCOUNT_UNLOCKED',
      method: 'SYSTEM',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return {
      user: await usersRepository.findById(userId),
      auditCourseId: resolveAuditCourseId(actor, targetCourses),
    };
  },

  async getLoginEvents(userId: number, actor: FreshPrincipal) {
    const { target } = await assertUserInScope(userId, actor, false);
    const isSuperAdmin = actor.roles.includes('SUPER_ADMIN');
    return loginEventsRepository.list({
      collegeId: target.collegeId,
      isSuperAdmin,
      userId,
      limit: 100,
    });
  },
};

function tempPasswordHashCheck(pwd: string): string {
  return pwd;
}

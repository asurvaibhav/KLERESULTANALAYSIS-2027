import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { normalizeIndianPhone } from '../../utils/security.js';

export interface DbUserRow extends RowDataPacket {
  id: number;
  college_id: number | null;
  username: string;
  email: string;
  phone: string | null;
  password_hash: string;
  full_name: string;
  designation: string;
  department: string;
  employee_code: string;
  account_status: 'invited' | 'active' | 'inactive' | 'locked';
  must_change_password: number;
  created_via: 'SELF_SIGNUP' | 'ADMIN' | 'SEED';
  activated_at: Date | string | null;
  failed_login_count: number;
  locked_until: Date | string | null;
  last_login_at: Date | string | null;
}

export interface DbOtpChallengeRow extends RowDataPacket {
  id: number;
  user_id: number | null;
  purpose: 'LOGIN' | 'PASSWORD_RESET' | 'ACTIVATION';
  channel: 'EMAIL' | 'SMS';
  destination_masked: string;
  code_hash: string;
  expires_at: Date | string;
  attempts: number;
  max_attempts: number;
  resend_count: number;
  last_sent_at: Date | string;
  verified_at: Date | string | null;
  consumed_at: Date | string | null;
  request_ip: string | null;
}

export interface DbOnboardingTokenRow extends RowDataPacket {
  id: number;
  user_id: number;
  token_hash: string;
  token_purpose: 'ONBOARDING' | 'ACTIVATION_CODE' | 'PASSWORD_RESET' | 'ACTIVATION_SESSION';
  expires_at: Date | string;
  attempts: number;
  max_attempts: number;
  revoked_at: Date | string | null;
  used_at: Date | string | null;
}

export interface DbRefreshTokenRow extends RowDataPacket {
  id: number;
  user_id: number;
  token_hash: string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
}

export const authRepository = {
  async findByIdentifier(identifier: string): Promise<DbUserRow | null> {
    const trimmed = identifier.trim();
    const normalizedPhone = normalizeIndianPhone(trimmed);
    const [rows] = await pool.execute<DbUserRow[]>(
      `SELECT id, college_id, username, email, phone, password_hash, full_name, designation, department,
              employee_code, account_status, must_change_password, created_via, activated_at,
              failed_login_count, locked_until, last_login_at
       FROM users
       WHERE LOWER(email) = LOWER(?)
          OR LOWER(username) = LOWER(?)
          ${normalizedPhone ? 'OR phone = ?' : ''}
       LIMIT 1`,
      normalizedPhone ? [trimmed, trimmed, normalizedPhone] : [trimmed, trimmed]
    );
    return rows[0] ?? null;
  },

  async findById(userId: number): Promise<DbUserRow | null> {
    const [rows] = await pool.execute<DbUserRow[]>(
      `SELECT id, college_id, username, email, phone, password_hash, full_name, designation, department,
              employee_code, account_status, must_change_password, created_via, activated_at,
              failed_login_count, locked_until, last_login_at, activation_expires_at
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [userId]
    );
    return rows[0] ?? null;
  },

  async findInvitedUserByPhone(phone: string): Promise<DbUserRow | null> {
    const normalized = normalizeIndianPhone(phone);
    if (!normalized) return null;
    const [rows] = await pool.execute<DbUserRow[]>(
      `SELECT id, college_id, username, email, phone, password_hash, full_name, designation, department,
              employee_code, account_status, must_change_password, created_via, activated_at,
              failed_login_count, locked_until, last_login_at, activation_expires_at
       FROM users
       WHERE phone = ? AND account_status = 'invited'
       LIMIT 1`,
      [normalized]
    );
    return rows[0] ?? null;
  },

  async findDuplicateSignup(email: string, phone: string): Promise<boolean> {
    const [rows] = await pool.execute<Array<RowDataPacket & { cnt: number }>>(
      `SELECT COUNT(*) AS cnt FROM users WHERE LOWER(email) = LOWER(?) OR phone = ?`,
      [email.trim(), phone]
    );
    return Number(rows[0]?.cnt ?? 0) > 0;
  },

  async findActiveCourseById(courseId: number): Promise<{
    id: number;
    course_code: string;
    course_name: string;
  } | null> {
    const [rows] = await pool.execute<
      Array<RowDataPacket & { id: number; course_code: string; course_name: string }>
    >(
      `SELECT id, course_code, course_name
       FROM courses
       WHERE id = ? AND is_active = 1
       LIMIT 1`,
      [courseId]
    );
    return rows[0] ?? null;
  },

  async createSelfSignupUser(params: {
    collegeId: number | null;
    fullName: string;
    email: string;
    phone: string;
    employeeCode: string;
    roleCode: 'COLLEGE_ADMIN' | 'SUPER_ADMIN';
    courseId?: number;
    courseLabel?: string;
    passwordHash: string;
  }): Promise<number> {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const username = params.email.toLowerCase();
      const [res] = await conn.execute<ResultSetHeader>(
        `INSERT INTO users
           (college_id, username, email, phone, password_hash, full_name, designation, department, employee_code,
            account_status, must_change_password, created_via, activated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Administration', ?, 'active', 0, 'SELF_SIGNUP', CURRENT_TIMESTAMP)`,
        [
          params.collegeId,
          username,
          params.email.toLowerCase(),
          params.phone,
          params.passwordHash,
          params.fullName,
          params.roleCode === 'SUPER_ADMIN' ? 'System Administrator' : 'College Admin',
          params.employeeCode || `ADM-${Date.now().toString().slice(-5)}`,
        ]
      );
      const userId = res.insertId;
      await conn.execute(
        `INSERT INTO user_roles (user_id, role_id)
         SELECT ?, id FROM roles WHERE role_code = ?`,
        [userId, params.roleCode]
      );
      if (params.roleCode === 'COLLEGE_ADMIN' && params.courseId) {
        await conn.execute(
          `INSERT INTO user_data_scopes
             (user_id, scope_type, scope_record_id, scope_label, access_level, valid_from, is_active, granted_by)
           VALUES (?, 'course', ?, ?, 'WRITE', CURDATE(), TRUE, ?)`,
          [
            userId,
            params.courseId,
            params.courseLabel ?? `Course #${params.courseId}`,
            userId,
          ]
        );
      }
      await conn.commit();
      return userId;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async findEffectiveRolesPermissionsAndScopes(userId: number): Promise<{
    roles: string[];
    permissions: string[];
    scopes: Array<{
      id: number;
      scopeType: string;
      scopeRecordId: number;
      scopeLabel: string;
      accessLevel: 'READ' | 'WRITE';
    }>;
  }> {
    const [roleRows] = await pool.execute<Array<RowDataPacket & { role_code: string }>>(
      `SELECT r.role_code
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = ?`,
      [userId]
    );
    const rolesSet = new Set(roleRows.map((r) => r.role_code));

    const [allocRows] = await pool.execute<
      Array<
        RowDataPacket & {
          offering_id: number;
          is_faculty: number;
          is_subject_incharge: number;
          section_label: string;
        }
      >
    >(
      `SELECT foa.offering_id, foa.is_faculty, foa.is_subject_incharge, ao.section_label
       FROM faculty_offering_assignments foa
       JOIN academic_offerings ao ON ao.id = foa.offering_id
       WHERE foa.faculty_user_id = ?
         AND foa.is_active = 1
         AND foa.valid_from <= CURDATE()
         AND (foa.valid_to IS NULL OR foa.valid_to >= CURDATE())`,
      [userId]
    );

    if (allocRows.some((a) => Boolean(a.is_subject_incharge))) {
      rolesSet.add('SUBJECT_INCHARGE');
    }
    if (allocRows.some((a) => Boolean(a.is_faculty))) {
      rolesSet.add('FACULTY');
    }

    const effectiveRoles = Array.from(rolesSet);
    const placeholders = effectiveRoles.map(() => '?').join(',');
    let permissions: string[] = [];
    if (effectiveRoles.length > 0) {
      const [permRows] = await pool.execute<
        Array<RowDataPacket & { permission_code: string }>
      >(
        `SELECT DISTINCT p.permission_code
         FROM roles r
         JOIN role_permissions rp ON rp.role_id = r.id
         JOIN permissions p ON p.id = rp.permission_id
         WHERE r.role_code IN (${placeholders})`,
        effectiveRoles
      );
      permissions = permRows.map((p) => p.permission_code);
    }

    const [scopeRows] = await pool.execute<
      Array<
        RowDataPacket & {
          id: number;
          scope_type: string;
          scope_record_id: number;
          scope_label: string;
          access_level: 'READ' | 'WRITE';
        }
      >
    >(
      `SELECT id, scope_type, scope_record_id, scope_label, access_level
       FROM user_data_scopes
       WHERE user_id = ?
         AND is_active = TRUE
         AND valid_from <= CURDATE()
         AND (valid_to IS NULL OR valid_to >= CURDATE())`,
      [userId]
    );

    const scopes = scopeRows.map((r) => ({
      id: r.id,
      scopeType: r.scope_type,
      scopeRecordId: r.scope_record_id,
      scopeLabel: r.scope_label,
      accessLevel: r.access_level,
    }));

    for (const alloc of allocRows) {
      const existing = scopes.find(
        (s) => s.scopeType === 'offering' && s.scopeRecordId === alloc.offering_id
      );
      const neededLevel = alloc.is_faculty ? 'WRITE' : 'READ';
      if (existing) {
        if (neededLevel === 'WRITE') existing.accessLevel = 'WRITE';
      } else {
        scopes.push({
          id: 900_000 + alloc.offering_id,
          scopeType: 'offering',
          scopeRecordId: alloc.offering_id,
          scopeLabel: alloc.section_label,
          accessLevel: neededLevel,
        });
      }
    }

    return { roles: effectiveRoles, permissions, scopes };
  },

  async recordFailedAttempt(userId: number, nextCount: number, lockUntil: Date | null): Promise<void> {
    if (lockUntil) {
      await pool.execute(
        `UPDATE users SET failed_login_count = ?, locked_until = ?, account_status = 'locked' WHERE id = ?`,
        [nextCount, lockUntil, userId]
      );
    } else {
      await pool.execute(
        `UPDATE users SET failed_login_count = ? WHERE id = ?`,
        [nextCount, userId]
      );
    }
  },

  async clearFailureAndTouchLogin(userId: number): Promise<void> {
    await pool.execute(
      `UPDATE users
       SET failed_login_count = 0,
           locked_until = NULL,
           account_status = CASE WHEN account_status = 'locked' THEN 'active' ELSE account_status END,
           last_login_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [userId]
    );
  },

  async insertRefreshToken(params: {
    userId: number;
    tokenHash: string;
    expiresAt: Date;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<void> {
    await pool.execute(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, request_ip, user_agent)
       VALUES (?, ?, ?, ?, ?)`,
      [
        params.userId,
        params.tokenHash,
        params.expiresAt,
        params.ipAddress ? params.ipAddress.slice(0, 45) : null,
        params.userAgent ? params.userAgent.slice(0, 400) : null,
      ]
    );
  },

  async findRefreshToken(tokenHash: string): Promise<DbRefreshTokenRow | null> {
    const [rows] = await pool.execute<DbRefreshTokenRow[]>(
      `SELECT id, user_id, token_hash, expires_at, revoked_at
       FROM refresh_tokens
       WHERE token_hash = ?
       LIMIT 1`,
      [tokenHash]
    );
    return rows[0] ?? null;
  },

  async rotateRefreshToken(oldId: number, newTokenHash: string): Promise<void> {
    await pool.execute(
      `UPDATE refresh_tokens
       SET revoked_at = CURRENT_TIMESTAMP, replaced_by_token_hash = ?
       WHERE id = ?`,
      [newTokenHash, oldId]
    );
  },

  async revokeRefreshTokenByHash(tokenHash: string): Promise<void> {
    await pool.execute(
      `UPDATE refresh_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE token_hash = ? AND revoked_at IS NULL`,
      [tokenHash]
    );
  },

  async revokeAllRefreshTokens(userId: number): Promise<void> {
    await pool.execute(
      `UPDATE refresh_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL`,
      [userId]
    );
  },

  async invalidatePriorOtpChallenges(userId: number, purpose: 'LOGIN' | 'PASSWORD_RESET' | 'ACTIVATION'): Promise<void> {
    await pool.execute(
      `UPDATE otp_challenges
       SET consumed_at = CURRENT_TIMESTAMP
       WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL`,
      [userId, purpose]
    );
  },

  async countRecentOtpSends(userId: number, purpose: 'LOGIN' | 'PASSWORD_RESET' | 'ACTIVATION'): Promise<number> {
    const [rows] = await pool.execute<Array<RowDataPacket & { cnt: number }>>(
      `SELECT COUNT(*) AS cnt
       FROM otp_challenges
       WHERE user_id = ? AND purpose = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR)`,
      [userId, purpose]
    );
    return Number(rows[0]?.cnt ?? 0);
  },

  async createOtpChallenge(params: {
    userId: number;
    purpose: 'LOGIN' | 'PASSWORD_RESET' | 'ACTIVATION';
    channel: 'EMAIL' | 'SMS';
    destinationMasked: string;
    expiresAt: Date;
    maxAttempts: number;
    ipAddress: string | null;
  }): Promise<number> {
    const [res] = await pool.execute<ResultSetHeader>(
      `INSERT INTO otp_challenges
         (user_id, purpose, channel, destination_masked, code_hash, expires_at, attempts, max_attempts, resend_count, last_sent_at, request_ip)
       VALUES (?, ?, ?, ?, '', ?, 0, ?, 0, CURRENT_TIMESTAMP, ?)`,
      [
        params.userId,
        params.purpose,
        params.channel,
        params.destinationMasked,
        params.expiresAt,
        params.maxAttempts,
        params.ipAddress ? params.ipAddress.slice(0, 45) : null,
      ]
    );
    return res.insertId;
  },

  async updateOtpChallengeHash(
    challengeId: number,
    codeHash: string,
    expiresAt?: Date,
    incrementResend = false
  ): Promise<void> {
    if (incrementResend && expiresAt) {
      await pool.execute(
        `UPDATE otp_challenges
         SET code_hash = ?, expires_at = ?, resend_count = resend_count + 1, last_sent_at = CURRENT_TIMESTAMP, attempts = 0
         WHERE id = ?`,
        [codeHash, expiresAt, challengeId]
      );
      return;
    }
    await pool.execute(`UPDATE otp_challenges SET code_hash = ? WHERE id = ?`, [
      codeHash,
      challengeId,
    ]);
  },

  async findOtpChallengeById(challengeId: number): Promise<DbOtpChallengeRow | null> {
    const [rows] = await pool.execute<DbOtpChallengeRow[]>(
      `SELECT * FROM otp_challenges WHERE id = ? LIMIT 1`,
      [challengeId]
    );
    return rows[0] ?? null;
  },

  async incrementOtpAttempt(challengeId: number, exhaust: boolean): Promise<void> {
    await pool.execute(
      `UPDATE otp_challenges
       SET attempts = attempts + 1
           ${exhaust ? ', consumed_at = CURRENT_TIMESTAMP' : ''}
       WHERE id = ?`,
      [challengeId]
    );
  },

  async consumeOtpChallenge(challengeId: number): Promise<void> {
    await pool.execute(
      `UPDATE otp_challenges
       SET verified_at = CURRENT_TIMESTAMP, consumed_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [challengeId]
    );
  },

  async insertOnboardingToken(params: {
    userId: number;
    tokenHash: string;
    purpose: 'ONBOARDING' | 'ACTIVATION_CODE' | 'PASSWORD_RESET';
    expiresAt: Date;
    maxAttempts?: number;
  }): Promise<void> {
    await pool.execute(
      `INSERT INTO onboarding_tokens (user_id, token_hash, token_purpose, expires_at, attempts, max_attempts)
       VALUES (?, ?, ?, ?, 0, ?)`,
      [params.userId, params.tokenHash, params.purpose, params.expiresAt, params.maxAttempts ?? 5]
    );
  },

  async findActiveActivationTokens(userId: number): Promise<DbOnboardingTokenRow[]> {
    const [rows] = await pool.execute<DbOnboardingTokenRow[]>(
      `SELECT * FROM onboarding_tokens
       WHERE user_id = ? AND token_purpose = 'ACTIVATION_CODE' AND used_at IS NULL AND revoked_at IS NULL
       ORDER BY id DESC`,
      [userId]
    );
    return rows;
  },

  async findTokenByHash(
    tokenHash: string,
    purpose: 'ONBOARDING' | 'ACTIVATION_CODE' | 'PASSWORD_RESET'
  ): Promise<DbOnboardingTokenRow | null> {
    const [rows] = await pool.execute<DbOnboardingTokenRow[]>(
      `SELECT * FROM onboarding_tokens
       WHERE token_hash = ? AND token_purpose = ?
       LIMIT 1`,
      [tokenHash, purpose]
    );
    return rows[0] ?? null;
  },

  async incrementOnboardingTokenAttempt(tokenId: number, revoke: boolean): Promise<void> {
    await pool.execute(
      `UPDATE onboarding_tokens
       SET attempts = attempts + 1
           ${revoke ? ', revoked_at = CURRENT_TIMESTAMP' : ''}
       WHERE id = ?`,
      [tokenId]
    );
  },

  async completePasswordAndRevokeTokens(params: {
    userId: number;
    passwordHash: string;
    usedTokenId?: number;
    revokeRefreshTokens?: boolean;
  }): Promise<void> {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(
        `UPDATE users
         SET password_hash = ?,
             account_status = 'active',
             must_change_password = 0,
             activated_at = COALESCE(activated_at, CURRENT_TIMESTAMP),
             password_changed_at = CURRENT_TIMESTAMP,
             failed_login_count = 0,
             locked_until = NULL
         WHERE id = ?`,
        [params.passwordHash, params.userId]
      );
      if (params.usedTokenId) {
        await conn.execute(
          `UPDATE onboarding_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [params.usedTokenId]
        );
      }
      await conn.execute(
        `UPDATE onboarding_tokens
         SET revoked_at = CURRENT_TIMESTAMP
         WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL`,
        [params.userId]
      );
      if (params.revokeRefreshTokens) {
        await conn.execute(
          `UPDATE refresh_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL`,
          [params.userId]
        );
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },
};

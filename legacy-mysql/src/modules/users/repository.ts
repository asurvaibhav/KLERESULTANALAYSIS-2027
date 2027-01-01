import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { generateUsernameBase } from '../../utils/security.js';
import type { UpsertUserInput } from './schema.js';

export interface DbListedUserRow extends RowDataPacket {
  id: number;
  college_id: number | null;
  username: string;
  email: string;
  phone: string | null;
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
  activation_expires_at?: Date | string | null;
  role_codes: string | null;
}

export interface DbScopeRow extends RowDataPacket {
  id: number;
  user_id: number;
  scope_type: 'course' | 'year' | 'semester' | 'division' | 'subject' | 'offering';
  scope_record_id: number;
  scope_label: string;
  access_level: 'READ' | 'WRITE';
  valid_from: Date | string;
  valid_to: Date | string | null;
  is_active: number;
}

function toIso(v: Date | string | null): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toDateStr(v: Date | string | null): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

export function mapUserRow(row: DbListedUserRow, scopes: DbScopeRow[] = []) {
  return {
    id: row.id,
    collegeId: row.college_id ?? null,
    username: row.username,
    email: row.email,
    phone: row.phone ?? '',
    fullName: row.full_name,
    designation: row.designation,
    department: row.department,
    employeeCode: row.employee_code,
    accountStatus: row.account_status,
    mustChangePassword: Boolean(row.must_change_password),
    createdVia: row.created_via,
    activatedAt: toIso(row.activated_at),
    failedLoginCount: Number(row.failed_login_count ?? 0),
    lockedUntil: toIso(row.locked_until),
    lastLoginAt: toIso(row.last_login_at),
    activationExpiresAt: toIso(row.activation_expires_at ?? null),
    roles: row.role_codes ? row.role_codes.split(',').filter(Boolean) : [],
    permissions: [],
    scopes: scopes.map((s) => ({
      id: Number(s.id),
      userId: Number(s.user_id),
      scopeType: s.scope_type,
      scopeRecordId: Number(s.scope_record_id),
      scopeLabel: s.scope_label,
      accessLevel: s.access_level,
      validFrom: toDateStr(s.valid_from) ?? '',
      validTo: toDateStr(s.valid_to),
      isActive: Boolean(s.is_active),
    })),
  };
}

export const usersRepository = {
  async listUsers() {
    const [rows] = await pool.execute<DbListedUserRow[]>(
      `SELECT u.*, GROUP_CONCAT(DISTINCT r.role_code ORDER BY r.id SEPARATOR ',') AS role_codes
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       GROUP BY u.id
       ORDER BY u.id DESC`
    );
    const [scopeRows] = await pool.execute<DbScopeRow[]>(
      `SELECT * FROM user_data_scopes WHERE is_active = 1 ORDER BY id ASC`
    );
    const scopesByUser = new Map<number, DbScopeRow[]>();
    for (const s of scopeRows) {
      const uid = Number(s.user_id);
      const list = scopesByUser.get(uid) ?? [];
      list.push(s);
      scopesByUser.set(uid, list);
    }
    return rows.map((r) => mapUserRow(r, scopesByUser.get(Number(r.id)) ?? []));
  },

  async findById(userId: number) {
    const [rows] = await pool.execute<DbListedUserRow[]>(
      `SELECT u.*, GROUP_CONCAT(DISTINCT r.role_code ORDER BY r.id SEPARATOR ',') AS role_codes
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       WHERE u.id = ?
       GROUP BY u.id
       LIMIT 1`,
      [userId]
    );
    if (!rows[0]) return null;
    const [scopeRows] = await pool.execute<DbScopeRow[]>(
      `SELECT * FROM user_data_scopes WHERE user_id = ? AND is_active = 1 ORDER BY id ASC`,
      [userId]
    );
    return mapUserRow(rows[0], scopeRows);
  },

  async generateUniqueUsername(email: string): Promise<string> {
    const base = generateUsernameBase(email);
    let candidate = base;
    let counter = 1;
    while (true) {
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT 1 FROM users WHERE username = ? LIMIT 1`,
        [candidate]
      );
      if (!rows[0]) return candidate;
      counter += 1;
      const suffix = String(counter);
      const maxBaseLen = 30 - suffix.length;
      candidate = `${base.slice(0, maxBaseLen)}${suffix}`;
    }
  },

  async findDuplicateGlobal(
    email: string,
    phone: string,
    excludeUserId?: number
  ): Promise<boolean> {
    const [rows] = await pool.execute<Array<RowDataPacket & { cnt: number }>>(
      `SELECT COUNT(*) AS cnt
       FROM users
       WHERE (LOWER(email) = LOWER(?) OR phone = ?)
         AND (? IS NULL OR id <> ?)`,
      [email.trim(), phone, excludeUserId ?? null, excludeUserId ?? null]
    );
    return Number(rows[0]?.cnt ?? 0) > 0;
  },

  async createInvitedUser(params: {
    collegeId: number | null;
    input: UpsertUserInput;
    normalizedPhone: string;
    passwordHash: string;
    activationExpiresAt: Date;
  }): Promise<number> {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      let username = params.input.username?.trim().toLowerCase();
      if (!username) {
        username = await this.generateUniqueUsername(params.input.email);
      }
      const [res] = await conn.execute<ResultSetHeader>(
        `INSERT INTO users
           (college_id, username, email, phone, password_hash, full_name, designation, department, employee_code,
            account_status, must_change_password, created_via, activation_expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'invited', 1, 'ADMIN', ?)`,
        [
          params.collegeId,
          username,
          params.input.email.trim().toLowerCase(),
          params.normalizedPhone,
          params.passwordHash,
          params.input.fullName.trim(),
          params.input.designation.trim(),
          params.input.department.trim(),
          params.input.employeeCode?.trim() || `KLE-${Date.now().toString().slice(-4)}`,
          params.activationExpiresAt,
        ]
      );
      const userId = res.insertId;

      for (const roleCode of params.input.roles) {
        await conn.execute(
          `INSERT INTO user_roles (user_id, role_id)
           SELECT ?, id FROM roles WHERE role_code = ?`,
          [userId, roleCode]
        );
      }

      for (const scope of params.input.scopes) {
        await conn.execute(
          `INSERT INTO user_data_scopes
             (user_id, scope_type, scope_record_id, scope_label, access_level, valid_from, valid_to, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            userId,
            scope.scopeType,
            scope.scopeRecordId,
            scope.scopeLabel,
            scope.accessLevel,
            scope.validFrom,
            scope.validTo ?? null,
            scope.isActive ? 1 : 0,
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

  async updateUser(
    userId: number,
    input: UpsertUserInput,
    normalizedPhone: string,
    collegeId: number | null
  ): Promise<void> {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(
        `UPDATE users
         SET college_id = ?, full_name = ?, email = ?, phone = ?, designation = ?, department = ?, employee_code = ?
         WHERE id = ?`,
        [
          collegeId,
          input.fullName.trim(),
          input.email.trim().toLowerCase(),
          normalizedPhone,
          input.designation.trim(),
          input.department.trim(),
          input.employeeCode?.trim() || '',
          userId,
        ]
      );
      await conn.execute(`DELETE FROM user_roles WHERE user_id = ?`, [userId]);
      for (const roleCode of input.roles) {
        await conn.execute(
          `INSERT INTO user_roles (user_id, role_id)
           SELECT ?, id FROM roles WHERE role_code = ?`,
          [userId, roleCode]
        );
      }
      await conn.execute(`DELETE FROM user_data_scopes WHERE user_id = ?`, [userId]);
      for (const scope of input.scopes) {
        await conn.execute(
          `INSERT INTO user_data_scopes
             (user_id, scope_type, scope_record_id, scope_label, access_level, valid_from, valid_to, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            userId,
            scope.scopeType,
            scope.scopeRecordId,
            scope.scopeLabel,
            scope.accessLevel,
            scope.validFrom,
            scope.validTo ?? null,
            scope.isActive ? 1 : 0,
          ]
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

  async replaceCredentialsAndTokens(params: {
    userId: number;
    passwordHash: string;
    activationExpiresAt: Date;
  }): Promise<void> {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(
        `UPDATE users
         SET password_hash = ?, must_change_password = 1, activation_expires_at = ?, account_status = CASE WHEN account_status = 'inactive' THEN 'inactive' ELSE 'invited' END
         WHERE id = ?`,
        [params.passwordHash, params.activationExpiresAt, params.userId]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async updateStatus(userId: number, status: 'invited' | 'active' | 'inactive' | 'locked') {
    await pool.execute(`UPDATE users SET account_status = ? WHERE id = ?`, [status, userId]);
    if (status === 'inactive') {
      await pool.execute(
        `UPDATE refresh_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL`,
        [userId]
      );
    }
  },

  async unlockAccount(userId: number) {
    await pool.execute(
      `UPDATE users
       SET failed_login_count = 0,
           locked_until = NULL,
           account_status = CASE WHEN account_status = 'locked' THEN 'active' ELSE account_status END
       WHERE id = ?`,
      [userId]
    );
  },
};

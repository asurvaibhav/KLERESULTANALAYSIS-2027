import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import bcrypt from 'bcrypt';
import { pool } from '../config/db.js';
import { logger } from '../utils/logger.js';

function normalizeIndianPhone(raw: string): string | null {
  const digits = raw.replace(/[\s\-()]/g, '');
  if (/^\+91[6-9]\d{9}$/.test(digits)) return digits;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (/^0?[6-9]\d{9}$/.test(digits)) {
    const ten = digits.startsWith('0') ? digits.slice(1) : digits;
    return `+91${ten}`;
  }
  return null;
}

function isStrongPassword(password: string): boolean {
  return (
    password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

async function main() {
  const rl = readline.createInterface({ input, output });
  try {
    output.write('\nKLE College Result Portal — Seed Super Admin\n');
    output.write('===========================================\n\n');

    const fullName = (await rl.question('Full Name: ')).trim();
    if (fullName.length < 3) {
      throw new Error('Full name must be at least 3 characters.');
    }

    const email = (await rl.question('Institutional Email: ')).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Please enter a valid email address.');
    }

    const rawPhone = (await rl.question('Mobile Number (+91XXXXXXXXXX or 10 digits): ')).trim();
    const phone = normalizeIndianPhone(rawPhone);
    if (!phone) {
      throw new Error('Invalid 10-digit Indian mobile number.');
    }

    const password = (await rl.question('Password (min 8 chars, upper, lower, digit, symbol): ')).trim();
    if (!isStrongPassword(password)) {
      throw new Error('Password does not meet complexity rules.');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const usernameBase = email.split('@')[0].replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40) || 'superadmin';
    const username = `${usernameBase}_${crypto.randomBytes(2).toString('hex')}`;
    const employeeCode = `KLE-SA-${crypto.randomInt(100, 999)}`;

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [existing] = await conn.execute<Array<{ id: number } & import('mysql2').RowDataPacket>>(
        'SELECT id FROM users WHERE LOWER(email) = ? OR phone = ? LIMIT 1',
        [email, phone]
      );
      if (existing.length > 0) {
        throw new Error('A user with this email or mobile number already exists.');
      }

      const [roleRows] = await conn.execute<Array<{ id: number } & import('mysql2').RowDataPacket>>(
        'SELECT id FROM roles WHERE role_code = ? LIMIT 1',
        ['SUPER_ADMIN']
      );
      if (!roleRows[0]) {
        throw new Error('SUPER_ADMIN role not found in database. Run database/seed.sql first.');
      }

      const [insertRes] = await conn.execute<import('mysql2').ResultSetHeader>(
        `INSERT INTO users (
           college_id, username, email, phone, password_hash, full_name,
           designation, department, employee_code, account_status,
           must_change_password, created_via, activated_at, password_changed_at
         ) VALUES (
           NULL, ?, ?, ?, ?, ?,
           'Director of Examinations', 'Head Office', ?, 'active',
           0, 'SEED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
         )`,
        [username, email, phone, passwordHash, fullName, employeeCode]
      );

      const userId = insertRes.insertId;
      await conn.execute(
        'INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)',
        [userId, roleRows[0].id]
      );

      await conn.execute(
        `INSERT INTO audit_logs (
           actor_user_id, actor_name, actor_role, action_code, entity_name,
           entity_record_id, source, new_value_snapshot, remarks
         ) VALUES (?, ?, 'SUPER_ADMIN', 'SUPER_ADMIN_SEEDED', 'users', ?, 'CLI', ?, ?)`,
        [
          userId,
          fullName,
          `USR-${userId}`,
          JSON.stringify({ email, phone, role: 'SUPER_ADMIN', createdVia: 'SEED' }),
          'Seeded Super Admin via seed:superadmin CLI',
        ]
      );

      await conn.commit();
      output.write(`\nSuper Admin created successfully (USR-${userId}).\n`);
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    logger.error({ err }, 'Failed to seed Super Admin');
    process.exitCode = 1;
  } finally {
    rl.close();
    await pool.end();
  }
}

void main();

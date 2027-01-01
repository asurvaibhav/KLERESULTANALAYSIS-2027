import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { whereCourse, type FreshPrincipal } from '../../middleware/courseScope.js';

export interface DbAllocationRow extends RowDataPacket {
  id: number;
  faculty_user_id: number;
  faculty_name: string;
  employee_code: string | null;
  offering_id: number;
  course_id?: number;
  is_faculty: number;
  is_subject_incharge: number;
  valid_from: Date | string;
  valid_to: Date | string | null;
  is_primary: number;
  is_active: number;
}

function toDateOnly(v: Date | string | null): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

export function mapAllocationRow(row: DbAllocationRow) {
  return {
    id: row.id,
    facultyUserId: row.faculty_user_id,
    facultyName: row.faculty_name,
    employeeCode: row.employee_code ?? '',
    offeringId: row.offering_id,
    courseId: row.course_id !== undefined ? Number(row.course_id) : undefined,
    isFaculty: Boolean(row.is_faculty),
    isSubjectIncharge: Boolean(row.is_subject_incharge),
    validFrom: toDateOnly(row.valid_from) ?? '',
    validTo: toDateOnly(row.valid_to),
    isPrimary: Boolean(row.is_primary),
    isActive: Boolean(row.is_active),
  };
}

export const allocationsRepository = {
  async listByYear(academicYearId: number, principal: FreshPrincipal) {
    const scope = whereCourse(principal, 'ao.course_id');
    const [rows] = await pool.execute<DbAllocationRow[]>(
      `SELECT foa.*, ao.course_id, u.full_name AS faculty_name, u.employee_code
       FROM faculty_offering_assignments foa
       JOIN academic_offerings ao ON ao.id = foa.offering_id
       JOIN users u ON u.id = foa.faculty_user_id
       WHERE ao.academic_year_id = ? AND ${scope.sql}
       ORDER BY foa.id DESC`,
      [academicYearId, ...scope.params]
    );
    return rows.map(mapAllocationRow);
  },

  async findById(id: number): Promise<DbAllocationRow | null> {
    const [rows] = await pool.execute<DbAllocationRow[]>(
      `SELECT foa.*, ao.course_id, u.full_name AS faculty_name, u.employee_code
       FROM faculty_offering_assignments foa
       JOIN academic_offerings ao ON ao.id = foa.offering_id
       JOIN users u ON u.id = foa.faculty_user_id
       WHERE foa.id = ?
       LIMIT 1`,
      [id]
    );
    return rows[0] ?? null;
  },

  async findActiveByFacultyAndOffering(
    facultyUserId: number,
    offeringId: number,
    excludeId?: number
  ): Promise<DbAllocationRow | null> {
    const [rows] = await pool.execute<DbAllocationRow[]>(
      `SELECT foa.*, ao.course_id, u.full_name AS faculty_name, u.employee_code
       FROM faculty_offering_assignments foa
       JOIN academic_offerings ao ON ao.id = foa.offering_id
       JOIN users u ON u.id = foa.faculty_user_id
       WHERE foa.faculty_user_id = ?
         AND foa.offering_id = ?
         AND foa.is_active = 1
         AND (? IS NULL OR foa.id <> ?)
       LIMIT 1`,
      [facultyUserId, offeringId, excludeId ?? null, excludeId ?? null]
    );
    return rows[0] ?? null;
  },

  async findActiveUser(userId: number) {
    const [rows] = await pool.execute<
      Array<RowDataPacket & { id: number; full_name: string; account_status: string }>
    >(
      'SELECT id, full_name, account_status FROM users WHERE id = ? LIMIT 1',
      [userId]
    );
    return rows[0] ?? null;
  },

  async findOfferingYear(offeringId: number) {
    const [rows] = await pool.execute<
      Array<RowDataPacket & { id: number; academic_year_id: number; course_id: number; is_current: number; year_label: string; section_label: string }>
    >(
      `SELECT ao.id, ao.academic_year_id, ao.course_id, ay.is_current, ay.year_label, ao.section_label
       FROM academic_offerings ao
       JOIN academic_years ay ON ay.id = ao.academic_year_id
       WHERE ao.id = ?
       LIMIT 1`,
      [offeringId]
    );
    return rows[0] ?? null;
  },

  async create(params: {
    facultyUserId: number;
    offeringId: number;
    isFaculty: boolean;
    isSubjectIncharge: boolean;
    validFrom: string;
    validTo: string | null;
    isPrimary: boolean;
    isActive: boolean;
  }) {
    const [res] = await pool.execute<ResultSetHeader>(
      `INSERT INTO faculty_offering_assignments
         (faculty_user_id, offering_id, is_faculty, is_subject_incharge, valid_from, valid_to, is_primary, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.facultyUserId,
        params.offeringId,
        params.isFaculty ? 1 : 0,
        params.isSubjectIncharge ? 1 : 0,
        params.validFrom,
        params.validTo,
        params.isFaculty && params.isPrimary ? 1 : 0,
        params.isActive ? 1 : 0,
      ]
    );
    const created = await this.findById(res.insertId);
    return created ? mapAllocationRow(created) : null;
  },

  async update(
    id: number,
    params: {
      facultyUserId: number;
      offeringId: number;
      isFaculty: boolean;
      isSubjectIncharge: boolean;
      validFrom: string;
      validTo: string | null;
      isPrimary: boolean;
      isActive: boolean;
    }
  ) {
    await pool.execute(
      `UPDATE faculty_offering_assignments
       SET faculty_user_id = ?,
           offering_id = ?,
           is_faculty = ?,
           is_subject_incharge = ?,
           valid_from = ?,
           valid_to = ?,
           is_primary = ?,
           is_active = ?
       WHERE id = ?`,
      [
        params.facultyUserId,
        params.offeringId,
        params.isFaculty ? 1 : 0,
        params.isSubjectIncharge ? 1 : 0,
        params.validFrom,
        params.validTo,
        params.isFaculty && params.isPrimary ? 1 : 0,
        params.isActive ? 1 : 0,
        id,
      ]
    );
    const updated = await this.findById(id);
    return updated ? mapAllocationRow(updated) : null;
  },

  async endAssignment(id: number, today: string) {
    await pool.execute(
      `UPDATE faculty_offering_assignments
       SET is_active = 0,
           valid_to = CASE WHEN valid_to IS NOT NULL AND valid_to < ? THEN valid_to ELSE ? END
       WHERE id = ?`,
      [today, today, id]
    );
    const updated = await this.findById(id);
    return updated ? mapAllocationRow(updated) : null;
  },

  async listActiveByUser(facultyUserId: number) {
    const [rows] = await pool.execute<DbAllocationRow[]>(
      `SELECT foa.*, u.full_name AS faculty_name, u.employee_code
       FROM faculty_offering_assignments foa
       JOIN users u ON u.id = foa.faculty_user_id
       WHERE foa.faculty_user_id = ? AND foa.is_active = 1`,
      [facultyUserId]
    );
    return rows.map(mapAllocationRow);
  },
};

import type { RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { whereCourse, type FreshPrincipal } from '../../middleware/courseScope.js';

export const academicYearRepository = {
  async listYears() {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, college_id, year_label, start_date, end_date, status, is_current
       FROM academic_years
       ORDER BY start_date DESC`
    );
    return rows;
  },
  async listOfferings(academicYearId: number, principal: FreshPrincipal) {
    const scope = whereCourse(principal, 'course_id');
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT * FROM academic_offerings WHERE academic_year_id = ? AND ${scope.sql} ORDER BY id DESC`,
      [academicYearId, ...scope.params]
    );
    return rows;
  },
};

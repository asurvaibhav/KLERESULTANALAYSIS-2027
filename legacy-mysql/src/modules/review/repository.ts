import type { RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { whereCourse, type FreshPrincipal } from '../../middleware/courseScope.js';

export const reviewRepository = {
  async listByYear(academicYearId: number, principal: FreshPrincipal) {
    const scope = whereCourse(principal, 'ao.course_id');
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ms.*, ao.course_id
       FROM marks_submissions ms
       JOIN academic_offerings ao ON ao.id = ms.offering_id
       WHERE ao.academic_year_id = ? AND ${scope.sql}
       ORDER BY ms.updated_at DESC`,
      [academicYearId, ...scope.params]
    );
    return rows;
  },
  async findByIdWithCourse(id: number) {
    const [rows] = await pool.execute<Array<RowDataPacket & { id: number; course_id: number }>>(
      `SELECT ms.id, ao.course_id
       FROM marks_submissions ms
       JOIN academic_offerings ao ON ao.id = ms.offering_id
       WHERE ms.id = ?
       LIMIT 1`,
      [id]
    );
    return rows[0] ?? null;
  },
};

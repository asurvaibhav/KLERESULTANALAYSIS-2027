import type { RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { whereCourse, type FreshPrincipal } from '../../middleware/courseScope.js';

export const studentsRepository = {
  async listByYear(academicYearId: number, principal: FreshPrincipal) {
    const scope = whereCourse(principal, 'se.course_id');
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT s.*, se.id AS enrolment_id, se.course_id, se.semester_id, se.division_id, se.roll_number, se.enrolment_status
       FROM student_enrolments se
       JOIN students s ON s.id = se.student_id
       WHERE se.academic_year_id = ? AND ${scope.sql}
       ORDER BY se.roll_number ASC`,
      [academicYearId, ...scope.params]
    );
    return rows;
  },
};

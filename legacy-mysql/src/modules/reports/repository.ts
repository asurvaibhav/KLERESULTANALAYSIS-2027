import type { RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { whereCourse, type FreshPrincipal } from '../../middleware/courseScope.js';

export const reportsRepository = {
  async hasStudentAccess(studentId: number, principal: FreshPrincipal): Promise<boolean> {
    const scope = whereCourse(principal, 'se.course_id');
    const [rows] = await pool.execute<Array<RowDataPacket & { id: number }>>(
      `SELECT se.id
       FROM student_enrolments se
       WHERE se.student_id = ? AND ${scope.sql}
       LIMIT 1`,
      [studentId, ...scope.params]
    );
    return rows.length > 0;
  },

  async getStudentMarks(studentId: number, principal: FreshPrincipal) {
    const scope = whereCourse(principal, 'se.course_id');
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ay.year_label, sem.semester_name, ei.exam_name, sub.subject_code, sub.subject_name,
              ac.max_marks, ac.passing_marks, me.marks_obtained, me.attendance_status, me.result_status,
              se.course_id
       FROM student_enrolments se
       JOIN academic_years ay ON ay.id = se.academic_year_id
       JOIN semesters sem ON sem.id = se.semester_id
       JOIN marks_entries me ON me.enrolment_id = se.id
       JOIN assessment_configs ac ON ac.id = me.assessment_config_id
       JOIN academic_offerings ao ON ao.id = ac.offering_id
       JOIN subjects sub ON sub.id = ao.subject_id
       JOIN exam_instances ei ON ei.id = ac.exam_id
       WHERE se.student_id = ? AND ${scope.sql}`,
      [studentId, ...scope.params]
    );
    return rows;
  },
};

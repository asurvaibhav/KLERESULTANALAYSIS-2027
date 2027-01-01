import type { RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';

export interface DbOfferingExamParity extends RowDataPacket {
  offering_id: number;
  offering_course_id: number;
  semester_number: number;
  section_label: string;
  exam_id: number;
  exam_course_id: number;
  semester_term: 'ODD' | 'EVEN';
}

export const marksRepository = {
  async findOfferingAndExam(offeringId: number, examId: number): Promise<DbOfferingExamParity | null> {
    const [rows] = await pool.execute<DbOfferingExamParity[]>(
      `SELECT ao.id AS offering_id,
              ao.course_id AS offering_course_id,
              s.semester_number,
              ao.section_label,
              ei.id AS exam_id,
              ei.course_id AS exam_course_id,
              ei.semester_term
       FROM academic_offerings ao
       JOIN semesters s ON s.id = ao.semester_id
       JOIN exam_instances ei ON ei.id = ?
       WHERE ao.id = ?
       LIMIT 1`,
      [examId, offeringId]
    );
    return rows[0] ?? null;
  },

  async getGrid(offeringId: number, examId: number) {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT me.*, ac.max_marks, ac.passing_marks
       FROM assessment_configs ac
       LEFT JOIN marks_entries me ON me.assessment_config_id = ac.id
       WHERE ac.offering_id = ? AND ac.exam_id = ?`,
      [offeringId, examId]
    );
    return rows;
  },
};

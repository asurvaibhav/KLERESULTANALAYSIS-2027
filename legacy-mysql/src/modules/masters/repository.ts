import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';

export const mastersRepository = {
  async getAll() {
    const [colleges] = await pool.execute<RowDataPacket[]>(`SELECT * FROM colleges`);
    const [programmeLevels] = await pool.execute<RowDataPacket[]>(`SELECT * FROM programme_levels`);
    const [courses] = await pool.execute<RowDataPacket[]>(`SELECT * FROM courses`);
    const [semesters] = await pool.execute<RowDataPacket[]>(`SELECT * FROM semesters ORDER BY course_id ASC, semester_number ASC`);
    const [divisions] = await pool.execute<RowDataPacket[]>(`SELECT * FROM divisions`);
    const [subjects] = await pool.execute<RowDataPacket[]>(`SELECT * FROM subjects`);
    const [examTypes] = await pool.execute<RowDataPacket[]>(
      `SELECT * FROM exam_types ORDER BY CASE WHEN category = 'MAKEUP' THEN 1 ELSE 0 END, default_sequence ASC, id ASC`
    );
    return { colleges, programmeLevels, courses, semesters, divisions, subjects, examTypes };
  },

  async upsertExamType(
    id: number | undefined,
    data: {
      collegeId: number;
      examTypeCode: string;
      examTypeName: string;
      category: 'INTERNAL' | 'END_SEMESTER' | 'MAKEUP';
      defaultSequence: number;
      isActive: boolean;
    }
  ) {
    const code = data.examTypeCode.toUpperCase().trim();
    if (id) {
      await pool.execute(
        `UPDATE exam_types SET exam_type_code = ?, exam_type_name = ?, category = ?, default_sequence = ?, is_active = ? WHERE id = ?`,
        [code, data.examTypeName.trim(), data.category, data.defaultSequence, data.isActive ? 1 : 0, id]
      );
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT * FROM exam_types WHERE id = ?`, [id]);
      return rows[0] ?? null;
    }
    const [res] = await pool.execute<ResultSetHeader>(
      `INSERT INTO exam_types (college_id, exam_type_code, exam_type_name, category, default_sequence, is_active) VALUES (?, ?, ?, ?, ?, ?)`,
      [data.collegeId, code, data.examTypeName.trim(), data.category, data.defaultSequence, data.isActive ? 1 : 0]
    );
    const [rows] = await pool.execute<RowDataPacket[]>(`SELECT * FROM exam_types WHERE id = ?`, [res.insertId]);
    return rows[0] ?? null;
  },
};

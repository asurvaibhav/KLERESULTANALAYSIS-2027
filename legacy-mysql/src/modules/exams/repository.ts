import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { whereCourse, type FreshPrincipal } from '../../middleware/courseScope.js';
import type { SaveAssessmentConfigInput, UpsertExamInput } from './schema.js';

export type ServerSemesterTerm = 'ODD' | 'EVEN';

export function serverSemesterTerm(semesterNumber: number): ServerSemesterTerm {
  return Math.abs(Math.trunc(semesterNumber)) % 2 === 1 ? 'ODD' : 'EVEN';
}

export interface DbExamRow extends RowDataPacket {
  id: number;
  academic_year_id: number;
  course_id: number;
  semester_term: ServerSemesterTerm;
  exam_type_id: number;
  exam_name: string;
  exam_sequence: number;
  start_date: Date | string;
  end_date: Date | string;
  status: 'SCHEDULED' | 'OPEN' | 'COMPLETED';
  exam_type_code?: string;
  exam_type_name?: string;
  category?: 'INTERNAL' | 'END_SEMESTER' | 'MAKEUP';
}

export interface DbAssessmentConfigRow extends RowDataPacket {
  id: number;
  offering_id: number;
  exam_id: number;
  max_marks: number | string;
  passing_marks: number | string;
  weightage: number | string;
  allow_decimal: number;
  absent_handling: 'MARK_ABSENT' | 'EXCLUDE_APPEARED';
  is_active: number;
}

export interface DbOfferingParityRow extends RowDataPacket {
  id: number;
  academic_year_id: number;
  course_id: number;
  semester_id: number;
  semester_number: number;
  section_label: string;
}

function toDateOnly(v: Date | string): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

export function mapExamRow(row: DbExamRow) {
  return {
    id: row.id,
    academicYearId: row.academic_year_id,
    courseId: row.course_id,
    semesterTerm: row.semester_term,
    examTypeId: row.exam_type_id,
    examName: row.exam_name,
    examSequence: row.exam_sequence,
    startDate: toDateOnly(row.start_date),
    endDate: toDateOnly(row.end_date),
    status: row.status,
  };
}

export function mapAssessmentConfigRow(row: DbAssessmentConfigRow) {
  return {
    id: row.id,
    offeringId: row.offering_id,
    examId: row.exam_id,
    maxMarks: Number(row.max_marks),
    passingMarks: Number(row.passing_marks),
    weightage: Number(row.weightage),
    allowDecimal: Boolean(row.allow_decimal),
    absentHandling: row.absent_handling,
    isActive: Boolean(row.is_active),
  };
}

export const examsRepository = {
  async listByYear(academicYearId: number, principal: FreshPrincipal) {
    const scope = whereCourse(principal, 'ei.course_id');
    const [rows] = await pool.execute<DbExamRow[]>(
      `SELECT ei.*, et.exam_type_code, et.exam_type_name, et.category
       FROM exam_instances ei
       JOIN exam_types et ON et.id = ei.exam_type_id
       WHERE ei.academic_year_id = ? AND ${scope.sql}
       ORDER BY CASE WHEN et.category = 'MAKEUP' THEN 1 ELSE 0 END, ei.exam_sequence ASC, ei.id ASC`,
      [academicYearId, ...scope.params]
    );
    return rows.map(mapExamRow);
  },

  async findById(id: number): Promise<DbExamRow | null> {
    const [rows] = await pool.execute<DbExamRow[]>(
      `SELECT ei.*, et.exam_type_code, et.exam_type_name, et.category
       FROM exam_instances ei
       JOIN exam_types et ON et.id = ei.exam_type_id
       WHERE ei.id = ?
       LIMIT 1`,
      [id]
    );
    return rows[0] ?? null;
  },

  async findYearInfo(academicYearId: number) {
    const [rows] = await pool.execute<
      Array<RowDataPacket & { id: number; year_label: string; is_current: number }>
    >(
      `SELECT id, year_label, is_current FROM academic_years WHERE id = ? LIMIT 1`,
      [academicYearId]
    );
    return rows[0] ?? null;
  },

  async createExam(data: UpsertExamInput) {
    const [res] = await pool.execute<ResultSetHeader>(
      `INSERT INTO exam_instances
         (academic_year_id, course_id, semester_term, exam_type_id, exam_name, exam_sequence, start_date, end_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.academicYearId,
        data.courseId,
        data.semesterTerm,
        data.examTypeId,
        data.examName.trim(),
        data.examSequence,
        data.startDate,
        data.endDate,
        data.status,
      ]
    );
    const created = await this.findById(res.insertId);
    return created ? mapExamRow(created) : null;
  },

  async updateExam(id: number, data: UpsertExamInput) {
    await pool.execute(
      `UPDATE exam_instances
       SET academic_year_id = ?,
           course_id = ?,
           semester_term = ?,
           exam_type_id = ?,
           exam_name = ?,
           exam_sequence = ?,
           start_date = ?,
           end_date = ?,
           status = ?
       WHERE id = ?`,
      [
        data.academicYearId,
        data.courseId,
        data.semesterTerm,
        data.examTypeId,
        data.examName.trim(),
        data.examSequence,
        data.startDate,
        data.endDate,
        data.status,
        id,
      ]
    );
    const updated = await this.findById(id);
    return updated ? mapExamRow(updated) : null;
  },

  async updateStatus(id: number, status: 'SCHEDULED' | 'OPEN' | 'COMPLETED') {
    await pool.execute(`UPDATE exam_instances SET status = ? WHERE id = ?`, [status, id]);
    const updated = await this.findById(id);
    return updated ? mapExamRow(updated) : null;
  },

  async getMarksLockStatus(examId: number) {
    const [rows] = await pool.execute<Array<RowDataPacket & { entry_count: number }>>(
      `SELECT COUNT(me.id) AS entry_count
       FROM marks_entries me
       JOIN assessment_configs ac ON ac.id = me.assessment_config_id
       WHERE ac.exam_id = ?`,
      [examId]
    );
    const entryCount = Number(rows[0]?.entry_count ?? 0);
    return { locked: entryCount > 0, entryCount };
  },

  async listConfigsByYear(academicYearId: number, principal: FreshPrincipal) {
    const scope = whereCourse(principal, 'ei.course_id');
    const [rows] = await pool.execute<DbAssessmentConfigRow[]>(
      `SELECT ac.*
       FROM assessment_configs ac
       JOIN exam_instances ei ON ei.id = ac.exam_id
       WHERE ei.academic_year_id = ? AND ${scope.sql}
       ORDER BY ac.id ASC`,
      [academicYearId, ...scope.params]
    );
    return rows.map(mapAssessmentConfigRow);
  },

  async findOfferingParity(offeringId: number): Promise<DbOfferingParityRow | null> {
    const [rows] = await pool.execute<DbOfferingParityRow[]>(
      `SELECT ao.id, ao.academic_year_id, ao.course_id, ao.semester_id, s.semester_number, ao.section_label
       FROM academic_offerings ao
       JOIN semesters s ON s.id = ao.semester_id
       WHERE ao.id = ?
       LIMIT 1`,
      [offeringId]
    );
    return rows[0] ?? null;
  },

  async findConfigById(id: number): Promise<DbAssessmentConfigRow | null> {
    const [rows] = await pool.execute<DbAssessmentConfigRow[]>(
      `SELECT * FROM assessment_configs WHERE id = ? LIMIT 1`,
      [id]
    );
    return rows[0] ?? null;
  },

  async findConfigByOfferingAndExam(
    offeringId: number,
    examId: number
  ): Promise<DbAssessmentConfigRow | null> {
    const [rows] = await pool.execute<DbAssessmentConfigRow[]>(
      `SELECT * FROM assessment_configs WHERE offering_id = ? AND exam_id = ? LIMIT 1`,
      [offeringId, examId]
    );
    return rows[0] ?? null;
  },

  async saveConfig(data: SaveAssessmentConfigInput, id?: number) {
    if (id) {
      await pool.execute(
        `UPDATE assessment_configs
         SET offering_id = ?, exam_id = ?, max_marks = ?, passing_marks = ?, weightage = ?, allow_decimal = ?, absent_handling = ?, is_active = ?
         WHERE id = ?`,
        [
          data.offeringId,
          data.examId,
          data.maxMarks,
          data.passingMarks,
          data.weightage,
          data.allowDecimal ? 1 : 0,
          data.absentHandling,
          data.isActive ? 1 : 0,
          id,
        ]
      );
      const updated = await this.findConfigById(id);
      return updated ? mapAssessmentConfigRow(updated) : null;
    }

    const [res] = await pool.execute<ResultSetHeader>(
      `INSERT INTO assessment_configs
         (offering_id, exam_id, max_marks, passing_marks, weightage, allow_decimal, absent_handling, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.offeringId,
        data.examId,
        data.maxMarks,
        data.passingMarks,
        data.weightage,
        data.allowDecimal ? 1 : 0,
        data.absentHandling,
        data.isActive ? 1 : 0,
      ]
    );
    const created = await this.findConfigById(res.insertId);
    return created ? mapAssessmentConfigRow(created) : null;
  },

  async saveConfigsBatch(
    examId: number,
    configs: Array<{
      id?: number;
      offeringId: number;
      maxMarks: number;
      passingMarks: number;
      weightage: number;
      allowDecimal: boolean;
      absentHandling: 'MARK_ABSENT' | 'EXCLUDE_APPEARED';
      isActive: boolean;
    }>
  ) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const saved: ReturnType<typeof mapAssessmentConfigRow>[] = [];
      for (const cfg of configs) {
        const [existingRows] = await conn.execute<DbAssessmentConfigRow[]>(
          `SELECT * FROM assessment_configs WHERE offering_id = ? AND exam_id = ? LIMIT 1`,
          [cfg.offeringId, examId]
        );
        const targetId = cfg.id ?? existingRows[0]?.id;
        if (targetId) {
          await conn.execute(
            `UPDATE assessment_configs
             SET max_marks = ?, passing_marks = ?, weightage = ?, allow_decimal = ?, absent_handling = ?, is_active = ?
             WHERE id = ?`,
            [
              cfg.maxMarks,
              cfg.passingMarks,
              cfg.weightage,
              cfg.allowDecimal ? 1 : 0,
              cfg.absentHandling,
              cfg.isActive ? 1 : 0,
              targetId,
            ]
          );
          const [rows] = await conn.execute<DbAssessmentConfigRow[]>(
            `SELECT * FROM assessment_configs WHERE id = ? LIMIT 1`,
            [targetId]
          );
          if (rows[0]) saved.push(mapAssessmentConfigRow(rows[0]));
        } else {
          const [res] = await conn.execute<ResultSetHeader>(
            `INSERT INTO assessment_configs
               (offering_id, exam_id, max_marks, passing_marks, weightage, allow_decimal, absent_handling, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              cfg.offeringId,
              examId,
              cfg.maxMarks,
              cfg.passingMarks,
              cfg.weightage,
              cfg.allowDecimal ? 1 : 0,
              cfg.absentHandling,
              cfg.isActive ? 1 : 0,
            ]
          );
          const [rows] = await conn.execute<DbAssessmentConfigRow[]>(
            `SELECT * FROM assessment_configs WHERE id = ? LIMIT 1`,
            [res.insertId]
          );
          if (rows[0]) saved.push(mapAssessmentConfigRow(rows[0]));
        }
      }
      await conn.commit();
      return saved;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },
};

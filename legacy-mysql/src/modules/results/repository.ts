import type { ExecuteValues, RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { whereCourse, type FreshPrincipal } from '../../middleware/courseScope.js';
import type { ResultsQuery } from './schema.js';

export const resultsRepository = {
  async getSummaryViews(query: ResultsQuery, principal: FreshPrincipal) {
    const academicYearId = query.academicYearId ?? 1;
    const subjScope = whereCourse(principal, 'v.course_id');
    const examScope = whereCourse(principal, 'course_id');
    const divScope = whereCourse(principal, 'v.course_id');

    const subjectParams: Array<ExecuteValues> = [academicYearId, ...subjScope.params];
    let subjectSql = `
      SELECT v.*
      FROM v_subject_result_summary v
      JOIN semesters s ON s.id = v.semester_id
      WHERE v.academic_year_id = ? AND ${subjScope.sql}`;
    if (query.courseId) {
      subjectSql += ' AND v.course_id = ?';
      subjectParams.push(query.courseId);
    }
    if (query.semesterId) {
      subjectSql += ' AND v.semester_id = ?';
      subjectParams.push(query.semesterId);
    }
    if (query.semesterTerm) {
      subjectSql += ` AND IF(MOD(s.semester_number, 2) = 1, 'ODD', 'EVEN') = ?`;
      subjectParams.push(query.semesterTerm);
    }
    const [subjects] = await pool.execute<RowDataPacket[]>(subjectSql, subjectParams);

    const examParams: Array<ExecuteValues> = [academicYearId, ...examScope.params];
    let examSql = `
      SELECT *
      FROM v_exam_result_summary
      WHERE academic_year_id = ? AND ${examScope.sql}`;
    if (query.courseId) {
      examSql += ' AND course_id = ?';
      examParams.push(query.courseId);
    }
    if (query.semesterTerm) {
      examSql += ' AND semester_term = ?';
      examParams.push(query.semesterTerm);
    }
    examSql += ` ORDER BY CASE WHEN category = 'MAKEUP' THEN 1 ELSE 0 END, exam_type_id ASC`;
    const [examsRaw] = await pool.execute<RowDataPacket[]>(examSql, examParams);

    // Exclude MAKEUP exam rows when zero records exist; also separate IA vs End-Sem comparison
    const exams = examsRaw.filter(
      (row) => row.category !== 'MAKEUP' || Number(row.total_records ?? 0) > 0
    );
    const iaVsEndSem = examsRaw.filter(
      (row) => row.category === 'INTERNAL' || row.category === 'END_SEMESTER'
    );

    const divParams: Array<ExecuteValues> = [academicYearId, ...divScope.params];
    let divSql = `
      SELECT v.*
      FROM v_division_result_summary v
      JOIN semesters s ON s.id = v.semester_id
      WHERE v.academic_year_id = ? AND ${divScope.sql}`;
    if (query.courseId) {
      divSql += ' AND v.course_id = ?';
      divParams.push(query.courseId);
    }
    if (query.semesterId) {
      divSql += ' AND v.semester_id = ?';
      divParams.push(query.semesterId);
    }
    if (query.semesterTerm) {
      divSql += ` AND IF(MOD(s.semester_number, 2) = 1, 'ODD', 'EVEN') = ?`;
      divParams.push(query.semesterTerm);
    }
    const [divisions] = await pool.execute<RowDataPacket[]>(divSql, divParams);

    return { subjects, exams, iaVsEndSem, divisions };
  },
};

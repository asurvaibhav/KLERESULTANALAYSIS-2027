import { assertCourseAllowed, type FreshPrincipal } from '../../middleware/courseScope.js';
import { AppError } from '../../utils/response.js';
import { examsRepository, serverSemesterTerm } from './repository.js';
import type {
  SaveAssessmentConfigInput,
  SaveAssessmentConfigsBatchInput,
  UpsertExamInput,
} from './schema.js';

function isMysqlDuplicateError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'ER_DUP_ENTRY'
  );
}

export const examsService = {
  async list(academicYearId: number, principal: FreshPrincipal) {
    return examsRepository.listByYear(academicYearId, principal);
  },

  async saveExam(
    payload: UpsertExamInput,
    existingId: number | undefined,
    principal: FreshPrincipal
  ) {
    assertCourseAllowed(principal, payload.courseId, 'Course');
    const targetId = existingId ?? payload.id;
    const year = await examsRepository.findYearInfo(payload.academicYearId);
    if (!year) {
      throw new AppError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found.');
    }
    if (!year.is_current) {
      throw new AppError(
        400,
        'ARCHIVED_YEAR',
        `Academic Year ${year.year_label} is archived and read-only.`
      );
    }

    try {
      if (targetId) {
        const before = await examsRepository.findById(targetId);
        if (!before) {
          throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam instance not found.');
        }
        assertCourseAllowed(principal, before.course_id, 'Exam instance');
        return await examsRepository.updateExam(targetId, payload);
      }
      return await examsRepository.createExam(payload);
    } catch (err) {
      if (isMysqlDuplicateError(err)) {
        throw new AppError(
          409,
          'DUPLICATE_EXAM',
          `Exam sequence #${payload.examSequence} already exists for this academic year, course, ${payload.semesterTerm.toLowerCase()} semester term, and exam type.`
        );
      }
      throw err;
    }
  },

  async updateStatus(
    examId: number,
    nextStatus: 'SCHEDULED' | 'OPEN' | 'COMPLETED',
    principal: FreshPrincipal
  ) {
    const exam = await examsRepository.findById(examId);
    if (!exam) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam instance not found.');
    }
    assertCourseAllowed(principal, exam.course_id, 'Exam instance');
    const year = await examsRepository.findYearInfo(exam.academic_year_id);
    if (year && !year.is_current) {
      throw new AppError(
        400,
        'ARCHIVED_YEAR',
        `Academic Year ${year.year_label} is archived and read-only.`
      );
    }

    const validNext: Record<'SCHEDULED' | 'OPEN' | 'COMPLETED', 'SCHEDULED' | 'OPEN' | 'COMPLETED' | null> = {
      SCHEDULED: 'OPEN',
      OPEN: 'COMPLETED',
      COMPLETED: null,
    };

    if (validNext[exam.status] !== nextStatus) {
      throw new AppError(
        400,
        'INVALID_STATUS_TRANSITION',
        `Invalid status transition from ${exam.status} to ${nextStatus}.`
      );
    }

    return examsRepository.updateStatus(examId, nextStatus);
  },

  async getMarksLockStatus(examId: number, principal: FreshPrincipal) {
    const exam = await examsRepository.findById(examId);
    if (!exam) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam instance not found.');
    }
    assertCourseAllowed(principal, exam.course_id, 'Exam instance');
    return examsRepository.getMarksLockStatus(examId);
  },

  async listConfigs(academicYearId: number, principal: FreshPrincipal) {
    return examsRepository.listConfigsByYear(academicYearId, principal);
  },

  async saveConfig(
    payload: SaveAssessmentConfigInput,
    existingId: number | undefined,
    principal: FreshPrincipal
  ) {
    const targetId = existingId ?? payload.id;
    const exam = await examsRepository.findById(payload.examId);
    if (!exam) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam instance not found.');
    }
    assertCourseAllowed(principal, exam.course_id, 'Exam instance');
    const year = await examsRepository.findYearInfo(exam.academic_year_id);
    if (year && !year.is_current) {
      throw new AppError(
        400,
        'ARCHIVED_YEAR',
        `Academic Year ${year.year_label} is archived and read-only.`
      );
    }

    const lock = await examsRepository.getMarksLockStatus(payload.examId);
    if (lock.locked) {
      throw new AppError(
        409,
        'EXAM_MARKS_LOCKED',
        'Assessment configurations are locked because marks already exist for this exam.'
      );
    }

    const offering = await examsRepository.findOfferingParity(payload.offeringId);
    if (!offering) {
      throw new AppError(404, 'OFFERING_NOT_FOUND', 'Academic offering not found.');
    }
    assertCourseAllowed(principal, offering.course_id, 'Academic offering');
    if (offering.academic_year_id !== exam.academic_year_id) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Offering academic year does not match exam academic year.'
      );
    }
    if (offering.course_id !== exam.course_id) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Offering course does not match exam course.'
      );
    }
    const offeringTerm = serverSemesterTerm(offering.semester_number);
    if (offeringTerm !== exam.semester_term) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Offering ${offering.section_label} belongs to an ${offeringTerm.toLowerCase()} semester and cannot be linked to an ${exam.semester_term.toLowerCase()} term exam.`
      );
    }

    if (targetId) {
      const existingConfig = await examsRepository.findConfigById(targetId);
      if (!existingConfig) {
        throw new AppError(404, 'NOT_FOUND', 'Assessment configuration not found.');
      }
      const existingExam = await examsRepository.findById(existingConfig.exam_id);
      assertCourseAllowed(principal, existingExam?.course_id, 'Assessment configuration');
    } else {
      const existing = await examsRepository.findConfigByOfferingAndExam(
        payload.offeringId,
        payload.examId
      );
      if (existing) {
        throw new AppError(
          409,
          'DUPLICATE_ASSESSMENT_CONFIG',
          'An assessment configuration already exists for this offering and exam.'
        );
      }
    }

    const config = await examsRepository.saveConfig(payload, targetId);
    return { config, courseId: exam.course_id };
  },

  async saveConfigsBatch(
    examId: number,
    payload: SaveAssessmentConfigsBatchInput,
    principal: FreshPrincipal
  ) {
    const exam = await examsRepository.findById(examId);
    if (!exam) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam instance not found.');
    }
    assertCourseAllowed(principal, exam.course_id, 'Exam instance');
    const year = await examsRepository.findYearInfo(exam.academic_year_id);
    if (year && !year.is_current) {
      throw new AppError(
        400,
        'ARCHIVED_YEAR',
        `Academic Year ${year.year_label} is archived and read-only.`
      );
    }

    const lock = await examsRepository.getMarksLockStatus(examId);
    if (lock.locked) {
      throw new AppError(
        409,
        'EXAM_MARKS_LOCKED',
        'Assessment configurations are locked because marks already exist for this exam.'
      );
    }

    for (const cfg of payload.configs) {
      const offering = await examsRepository.findOfferingParity(cfg.offeringId);
      if (!offering) {
        throw new AppError(
          404,
          'OFFERING_NOT_FOUND',
          `Offering #${cfg.offeringId} could not be resolved.`
        );
      }
      assertCourseAllowed(principal, offering.course_id, 'Academic offering');
      if (
        offering.academic_year_id !== exam.academic_year_id ||
        offering.course_id !== exam.course_id ||
        serverSemesterTerm(offering.semester_number) !== exam.semester_term
      ) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `Offering ${offering.section_label} semester parity does not match exam term (${exam.semester_term}).`
        );
      }
    }

    const configs = await examsRepository.saveConfigsBatch(examId, payload.configs);
    return { configs, courseId: exam.course_id };
  },
};

import { assertCourseAllowed, type FreshPrincipal } from '../../middleware/courseScope.js';
import { AppError } from '../../utils/response.js';
import { serverSemesterTerm } from '../exams/repository.js';
import { marksRepository } from './repository.js';

export const marksService = {
  async getGrid(offeringId: number, examId: number, principal: FreshPrincipal) {
    const pair = await marksRepository.findOfferingAndExam(offeringId, examId);
    if (!pair) {
      throw new AppError(404, 'NOT_FOUND', 'Academic offering or exam instance not found.');
    }
    assertCourseAllowed(principal, pair.offering_course_id, 'Academic offering');
    assertCourseAllowed(principal, pair.exam_course_id, 'Exam instance');
    if (
      pair.offering_course_id !== pair.exam_course_id ||
      serverSemesterTerm(pair.semester_number) !== pair.semester_term
    ) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Selected exam term (${pair.semester_term}) does not match offering ${pair.section_label} semester.`
      );
    }
    return marksRepository.getGrid(offeringId, examId);
  },

  async saveDraft(offeringId: number, examId: number, principal: FreshPrincipal): Promise<number> {
    if (offeringId && examId) {
      const pair = await marksRepository.findOfferingAndExam(offeringId, examId);
      if (!pair) {
        throw new AppError(404, 'NOT_FOUND', 'Academic offering or exam instance not found.');
      }
      assertCourseAllowed(principal, pair.offering_course_id, 'Academic offering');
      assertCourseAllowed(principal, pair.exam_course_id, 'Exam instance');
    }
    throw new AppError(501, 'NOT_IMPLEMENTED', 'Marks draft save endpoint scaffolded for MySQL runtime.');
  },

  async submitBatch(offeringId: number, examId: number, principal: FreshPrincipal): Promise<number> {
    if (offeringId && examId) {
      const pair = await marksRepository.findOfferingAndExam(offeringId, examId);
      if (!pair) {
        throw new AppError(404, 'NOT_FOUND', 'Academic offering or exam instance not found.');
      }
      assertCourseAllowed(principal, pair.offering_course_id, 'Academic offering');
      assertCourseAllowed(principal, pair.exam_course_id, 'Exam instance');
    }
    throw new AppError(501, 'NOT_IMPLEMENTED', 'Marks batch submit endpoint scaffolded for MySQL runtime.');
  },
};

import { assertCourseAllowed, type FreshPrincipal } from '../../middleware/courseScope.js';
import { AppError } from '../../utils/response.js';
import { studentsRepository } from './repository.js';

export const studentsService = {
  async list(academicYearId: number, principal: FreshPrincipal) {
    return studentsRepository.listByYear(academicYearId, principal);
  },
  async save(courseId: number, principal: FreshPrincipal) {
    assertCourseAllowed(principal, courseId, 'Course');
    throw new AppError(501, 'NOT_IMPLEMENTED', 'Student upsert endpoint scaffolded for MySQL runtime.');
  },
};

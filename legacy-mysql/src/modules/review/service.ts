import { assertCourseAllowed, type FreshPrincipal } from '../../middleware/courseScope.js';
import { AppError } from '../../utils/response.js';
import { reviewRepository } from './repository.js';

export const reviewService = {
  async list(academicYearId: number, principal: FreshPrincipal) {
    return reviewRepository.listByYear(academicYearId, principal);
  },
  async decide(submissionId: number, principal: FreshPrincipal): Promise<number> {
    const sub = await reviewRepository.findByIdWithCourse(submissionId);
    if (!sub) {
      throw new AppError(404, 'NOT_FOUND', 'Marks submission not found.');
    }
    assertCourseAllowed(principal, sub.course_id, 'Marks submission');
    throw new AppError(501, 'NOT_IMPLEMENTED', 'Review decision endpoint scaffolded for MySQL runtime.');
  },
};

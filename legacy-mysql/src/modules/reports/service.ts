import type { FreshPrincipal } from '../../middleware/courseScope.js';
import { AppError } from '../../utils/response.js';
import { reportsRepository } from './repository.js';

export const reportsService = {
  async getStudentReport(studentId: number, principal: FreshPrincipal) {
    const allowed = await reportsRepository.hasStudentAccess(studentId, principal);
    if (!allowed) {
      throw new AppError(404, 'NOT_FOUND', 'Student not found.');
    }
    return reportsRepository.getStudentMarks(studentId, principal);
  },
};

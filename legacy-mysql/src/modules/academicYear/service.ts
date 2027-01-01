import type { FreshPrincipal } from '../../middleware/courseScope.js';
import { AppError } from '../../utils/response.js';
import { academicYearRepository } from './repository.js';

export const academicYearService = {
  async listYears() {
    return academicYearRepository.listYears();
  },
  async listOfferings(academicYearId: number, principal: FreshPrincipal) {
    return academicYearRepository.listOfferings(academicYearId, principal);
  },
  async createCurrentYear(startDate: string) {
    const year = new Date(startDate).getFullYear();
    if (year > new Date().getFullYear()) {
      throw new AppError(
        400,
        'FUTURE_YEAR_FORBIDDEN',
        'Future academic years cannot be created. Only the current academic year is allowed.'
      );
    }
    throw new AppError(501, 'NOT_IMPLEMENTED', 'Academic year creation endpoint scaffolded for MySQL runtime.');
  },
};

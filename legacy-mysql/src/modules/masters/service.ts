import { filterByCourse, type FreshPrincipal } from '../../middleware/courseScope.js';
import { AppError } from '../../utils/response.js';
import { mastersRepository } from './repository.js';

export const mastersService = {
  async list(principal: FreshPrincipal) {
    const all = await mastersRepository.getAll();
    return {
      colleges: all.colleges,
      programmeLevels: all.programmeLevels,
      courses: filterByCourse(principal, all.courses, (c) => Number(c.id)),
      semesters: filterByCourse(principal, all.semesters, (s) => Number(s.course_id)),
      divisions: filterByCourse(principal, all.divisions, (d) => Number(d.course_id)),
      subjects: filterByCourse(principal, all.subjects, (s) => Number(s.course_id)),
      examTypes: all.examTypes,
    };
  },
  async saveCourse() {
    throw new AppError(501, 'NOT_IMPLEMENTED', 'Master write endpoint scaffolded for MySQL runtime.');
  },
  async saveExamType(
    id: number | undefined,
    data: Parameters<typeof mastersRepository.upsertExamType>[1]
  ) {
    const row = await mastersRepository.upsertExamType(id, data);
    if (!row) {
      throw new AppError(404, 'NOT_FOUND', 'Exam type not found.');
    }
    return row;
  },
};

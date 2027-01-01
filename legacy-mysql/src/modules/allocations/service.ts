import { assertCourseAllowed, type FreshPrincipal } from '../../middleware/courseScope.js';
import { AppError } from '../../utils/response.js';
import { allocationsRepository } from './repository.js';
import type { SaveAllocationInput } from './schema.js';

export const allocationsService = {
  async list(academicYearId: number, principal: FreshPrincipal) {
    return allocationsRepository.listByYear(academicYearId, principal);
  },

  async save(
    payload: SaveAllocationInput,
    existingId: number | undefined,
    principal: FreshPrincipal
  ) {
    const targetId = existingId ?? payload.id;
    const isActive = payload.isActive ?? true;

    const off = await allocationsRepository.findOfferingYear(payload.offeringId);
    if (!off) {
      throw new AppError(404, 'OFFERING_NOT_FOUND', 'Academic offering not found.');
    }
    assertCourseAllowed(principal, off.course_id, 'Academic offering');
    if (!off.is_current) {
      throw new AppError(
        400,
        'ARCHIVED_YEAR',
        `Academic Year ${off.year_label} is archived and read-only.`
      );
    }

    const user = await allocationsRepository.findActiveUser(payload.facultyUserId);
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Faculty user not found.');
    }
    if (user.account_status !== 'active') {
      throw new AppError(
        400,
        'USER_NOT_ACTIVE',
        'Only active users can be assigned to offerings.'
      );
    }

    const normalizedPrimary = payload.isFaculty ? payload.isPrimary : false;
    const validTo = payload.validTo ? payload.validTo : null;

    if (isActive) {
      const conflict = await allocationsRepository.findActiveByFacultyAndOffering(
        payload.facultyUserId,
        payload.offeringId,
        targetId
      );
      if (conflict) {
        throw new AppError(
          409,
          'DUPLICATE_ACTIVE_ASSIGNMENT',
          `${user.full_name} already has an active assignment for this offering. Edit the existing assignment instead.`
        );
      }
    }

    if (targetId) {
      const before = await allocationsRepository.findById(targetId);
      if (!before) {
        throw new AppError(404, 'ALLOCATION_NOT_FOUND', 'Allocation not found.');
      }
      assertCourseAllowed(principal, before.course_id, 'Allocation');
      const updated = await allocationsRepository.update(targetId, {
        facultyUserId: payload.facultyUserId,
        offeringId: payload.offeringId,
        isFaculty: payload.isFaculty,
        isSubjectIncharge: payload.isSubjectIncharge,
        validFrom: payload.validFrom,
        validTo,
        isPrimary: normalizedPrimary,
        isActive,
      });
      return updated;
    }

    return allocationsRepository.create({
      facultyUserId: payload.facultyUserId,
      offeringId: payload.offeringId,
      isFaculty: payload.isFaculty,
      isSubjectIncharge: payload.isSubjectIncharge,
      validFrom: payload.validFrom,
      validTo,
      isPrimary: normalizedPrimary,
      isActive,
    });
  },

  async toggleStatus(id: number, principal: FreshPrincipal) {
    const existing = await allocationsRepository.findById(id);
    if (!existing) {
      throw new AppError(404, 'ALLOCATION_NOT_FOUND', 'Allocation not found.');
    }
    assertCourseAllowed(principal, existing.course_id, 'Allocation');
    const nextActive = !existing.is_active;
    if (nextActive) {
      const conflict = await allocationsRepository.findActiveByFacultyAndOffering(
        existing.faculty_user_id,
        existing.offering_id,
        id
      );
      if (conflict) {
        throw new AppError(
          409,
          'DUPLICATE_ACTIVE_ASSIGNMENT',
          'Another active assignment already exists for this faculty and offering.'
        );
      }
    }

    const toDate = (v: Date | string | null) =>
      v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null;

    return allocationsRepository.update(id, {
      facultyUserId: existing.faculty_user_id,
      offeringId: existing.offering_id,
      isFaculty: Boolean(existing.is_faculty),
      isSubjectIncharge: Boolean(existing.is_subject_incharge),
      validFrom: toDate(existing.valid_from) ?? '',
      validTo: toDate(existing.valid_to),
      isPrimary: Boolean(existing.is_primary),
      isActive: nextActive,
    });
  },

  async end(id: number, principal: FreshPrincipal) {
    const existing = await allocationsRepository.findById(id);
    if (!existing) {
      throw new AppError(404, 'ALLOCATION_NOT_FOUND', 'Allocation not found.');
    }
    assertCourseAllowed(principal, existing.course_id, 'Allocation');
    const off = await allocationsRepository.findOfferingYear(existing.offering_id);
    if (off && !off.is_current) {
      throw new AppError(
        400,
        'ARCHIVED_YEAR',
        `Academic Year ${off.year_label} is archived and read-only.`
      );
    }
    const today = new Date().toISOString().slice(0, 10);
    return allocationsRepository.endAssignment(id, today);
  },
};

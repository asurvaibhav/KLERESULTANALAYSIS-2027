import {
  getAllowedCourseIds,
  getManagedUserIdsDb,
  type FreshPrincipal,
} from '../../middleware/courseScope.js';
import { auditRepository } from './repository.js';

export const auditService = {
  async list(
    filters: {
      actionCode?: string;
      entityName?: string;
      courseId?: number;
      fromDate?: string;
      toDate?: string;
    },
    principal: FreshPrincipal
  ) {
    const isSuperAdmin = principal.roles.includes('SUPER_ADMIN');
    if (isSuperAdmin) {
      return auditRepository.listLogs({
        ...filters,
        isSuperAdmin: true,
      });
    }

    const allowed = getAllowedCourseIds(principal);
    if (allowed !== 'ALL' && allowed.length === 0) {
      return [];
    }
    const allowedCourseIds = allowed === 'ALL' ? undefined : allowed;
    if (
      filters.courseId !== undefined &&
      allowedCourseIds &&
      !allowedCourseIds.includes(filters.courseId)
    ) {
      return [];
    }
    const managedUserIds = (await getManagedUserIdsDb(principal)) ?? [];
    return auditRepository.listLogs({
      ...filters,
      isSuperAdmin: false,
      allowedCourseIds,
      managedUserIds,
    });
  },
};

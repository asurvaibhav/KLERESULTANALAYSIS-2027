import { canUserAccessRoute } from '@/src/app/navConfig';
import {
  hasAnyPermission,
  hasPermission,
  isOfferingInUserScope,
} from '@/src/lib/permissions';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import type { AcademicOffering, PermissionCode } from '@/src/types';

export function usePermission() {
  const user = useAuthStore((s) => s.user);
  const isReadOnlyYear = useFilterStore((s) => s.isReadOnlyYear);

  return {
    user,
    roles: user?.roles ?? [],
    permissions: user?.permissions ?? [],
    scopes: user?.scopes ?? [],
    isReadOnlyYear,
    hasPermission: (perm: PermissionCode) => hasPermission(user, perm),
    hasAnyPermission: (perms: PermissionCode[]) => hasAnyPermission(user, perms),
    canWrite: (perm: PermissionCode) =>
      !isReadOnlyYear && hasPermission(user, perm),
    canAccessPath: (pathname: string) => canUserAccessRoute(user, pathname),
    isOfferingInScope: (offering: AcademicOffering) =>
      isOfferingInUserScope(user, offering),
  };
}

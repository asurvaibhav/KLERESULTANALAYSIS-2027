import React from 'react';
import { usePermission } from '@/src/hooks/usePermission';
import type { PermissionCode } from '@/src/types';

export interface PermissionGateProps {
  permission?: PermissionCode;
  anyOf?: PermissionCode[];
  requireWriteYear?: boolean;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

export const PermissionGate: React.FC<PermissionGateProps> = ({
  permission,
  anyOf,
  requireWriteYear = false,
  fallback = null,
  children,
}) => {
  const { hasPermission, hasAnyPermission, isReadOnlyYear } = usePermission();

  if (requireWriteYear && isReadOnlyYear) {
    return <>{fallback}</>;
  }

  if (permission && !hasPermission(permission)) {
    return <>{fallback}</>;
  }

  if (anyOf && anyOf.length > 0 && !hasAnyPermission(anyOf)) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
};

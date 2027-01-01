import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { canUserAccessRoute } from '@/src/app/navConfig';
import { useAuthStore } from '@/src/store/authStore';

export const RequirePermission: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();

  if (!canUserAccessRoute(user, location.pathname)) {
    return <Navigate to="/403" replace />;
  }

  return <>{children}</>;
};

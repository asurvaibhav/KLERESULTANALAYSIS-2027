import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuthStore } from '@/src/store/authStore';

export const PublicOnlyRoute: React.FC = () => {
  const { user, isAuthenticated, hydrated } = useAuthStore();

  if (!hydrated) {
    return (
      <div className="h-dvh w-screen flex items-center justify-center bg-canvas">
        <div className="h-9 w-9 rounded-full border-3 border-primary-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  if (isAuthenticated && user) {
    if (user.mustChangePassword) {
      return <Navigate to="/set-password" replace />;
    }
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
};

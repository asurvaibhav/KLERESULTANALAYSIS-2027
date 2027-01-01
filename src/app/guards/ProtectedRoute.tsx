import React from 'react';
import { motion } from 'framer-motion';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import { ProfileSetupRequiredScreen } from '@/src/components/setup/ProfileSetupRequiredScreen';
import { useAuthStore } from '@/src/store/authStore';

export const ProtectedRoute: React.FC = () => {
  const { user, isAuthenticated, hydrated, profileMissing, profileMissingEmail } =
    useAuthStore();
  const location = useLocation();

  if (!hydrated) {
    return (
      <div className="h-dvh w-screen flex items-center justify-center bg-canvas">
        <motion.div
          className="flex flex-col items-center gap-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.35 }}
        >
          <BrandLogo variant="full" size="xl" align="center" />
          <div aria-hidden="true" className="h-[2px] w-28 bg-primary-500" />
          <p className="text-[13px] font-bold text-ink-500">
            Loading institutional session...
          </p>
        </motion.div>
      </div>
    );
  }

  if (profileMissing) {
    return <ProfileSetupRequiredScreen email={profileMissingEmail} />;
  }

  if (!isAuthenticated || !user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }

  if (user.mustChangePassword && location.pathname !== '/set-password') {
    return <Navigate to="/set-password" replace />;
  }

  return <Outlet />;
};

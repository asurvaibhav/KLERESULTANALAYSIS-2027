import { useEffect, useMemo } from 'react';
import { SupabaseSetupScreen } from '@/src/components/setup/SupabaseSetupScreen';
import { getMissingEnvVariables } from '@/src/config/env';
import { useAuthStore } from '@/src/store/authStore';
import { AppProviders } from './app/providers';
import { AppRouter } from './app/router';

export default function App() {
  const missingEnv = useMemo(() => getMissingEnvVariables(), []);
  const hydrateSession = useAuthStore((s) => s.hydrateSession);

  useEffect(() => {
    if (missingEnv.length > 0) return;
    void hydrateSession();
  }, [hydrateSession, missingEnv.length]);

  if (missingEnv.length > 0) {
    return <SupabaseSetupScreen missingVariables={missingEnv} />;
  }

  return (
    <AppProviders>
      <AppRouter />
    </AppProviders>
  );
}

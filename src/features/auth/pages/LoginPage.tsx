import React, { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, Database, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button, Checkbox, Input } from '@/src/components/ui';
import { getAppEnv } from '@/src/config/env';
import { cn } from '@/src/lib/format';
import { AuthServiceError, authService } from '@/src/services/authService';
import {
  getSupabaseConnectionStatus,
  subscribeSupabaseConnectionStatus,
  verifySupabaseConnection,
  type SupabaseConnectionStatus,
} from '@/src/services/supabase/supabaseClient';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import { AuthLayout } from '../components/AuthLayout';

const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, 'Enter your institutional email, mobile number, or username.'),
  password: z.string().min(1, 'Enter your password.'),
  rememberMe: z.boolean(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    user,
    setSessionUser,
    sessionExpiredNotice,
    clearExpiredNotice,
    isDirectLoginFallback,
    setDirectLoginFallback,
  } = useAuthStore();
  const addToast = useUiStore((s) => s.addToast);

  const [showPwd, setShowPwd] = useState(false);
  const [serverError, setServerError] = useState('');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [lockSeconds, setLockSeconds] = useState(0);

  const env = getAppEnv();
  const [connectionStatus, setConnectionStatus] = useState<SupabaseConnectionStatus>(
    () => getSupabaseConnectionStatus()
  );

  const [setupAvailable, setSetupAvailable] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeSupabaseConnectionStatus(setConnectionStatus);
    void verifySupabaseConnection();
    return unsubscribe;
  }, []);

  useEffect(() => {
    let active = true;
    authService
      .getPublicConfig()
      .then((cfg) => {
        if (active) setSetupAvailable(cfg.setupAvailable === true);
      })
      .catch(() => {
        if (active) setSetupAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);
  const showDiagnosticsLink =
    env.showDiagnostics || Boolean(user?.roles.includes('SUPER_ADMIN'));
  const showDirectLoginBanner = env.allowDirectLogin || isDirectLoginFallback;
  const fromPath =
    (location.state as { from?: string } | null)?.from ?? '/dashboard';

  const {
    register,
    watch,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      identifier: '',
      password: '',
      rememberMe: true,
    },
  });

  const rememberMeChecked = watch('rememberMe');

  useEffect(() => {
    if (sessionExpiredNotice) {
      addToast({
        title: 'Your session expired',
        description: 'Please sign in again to continue.',
        variant: 'warning',
      });
      clearExpiredNotice();
    }
  }, [sessionExpiredNotice, addToast, clearExpiredNotice]);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockSeconds((prev) => {
        if (prev <= 1) {
          setServerError('');
          setErrorCode(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockSeconds]);

  const executeLogin = async (values: LoginFormValues) => {
    setServerError('');
    setErrorCode(null);
    try {
      const res = await authService.login(
        values.identifier,
        values.password,
        values.rememberMe
      );

      if ('directLoginFallback' in res && res.directLoginFallback) {
        setDirectLoginFallback(true);
      }

      if (res.status === 'OTP_REQUIRED') {
        addToast({
          title: 'Verification code sent',
          description: `Check ${res.maskedDestination} for your 6-digit code.`,
          variant: 'info',
        });
        navigate('/login/verify', {
          replace: true,
          state: {
            challengeId: res.challengeId,
            channel: res.channel,
            maskedDestination: res.maskedDestination,
            expiresInSec: res.expiresInSec,
            resendCooldownSec: res.resendCooldownSec,
            attemptsRemaining: res.attemptsRemaining,
            demoCode: res.demoCode,
            rememberMe: values.rememberMe,
            fromPath,
          },
        });
        return;
      }

      if (res.status === 'PASSWORD_CHANGE_REQUIRED') {
        if (res.token) {
          setSessionUser(res.user, res.token);
        }
        addToast({
          title: 'Password update required',
          description: 'Please set a strong personal password to continue.',
          variant: 'info',
        });
        navigate('/set-password', {
          replace: true,
          state: {
            changePasswordToken: res.changePasswordToken,
            user: res.user,
          },
        });
        return;
      }

      setSessionUser(res.user, res.token);
      addToast({
        title: `Welcome, ${res.user.fullName}`,
        variant: 'success',
      });
      navigate(fromPath, { replace: true });
    } catch (err) {
      setShakeKey((k) => k + 1);
      if (err instanceof AuthServiceError) {
        setErrorCode(err.code);
        if (err.code === 'ACCOUNT_LOCKED') {
          setLockSeconds(err.retryAfterSeconds ?? 60);
        }
      } else {
        setErrorCode(null);
      }
      setServerError(
        err instanceof Error ? err.message : 'Unable to sign in.'
      );
    }
  };

  return (
    <AuthLayout>
      <form
        key={shakeKey}
        onSubmit={handleSubmit(executeLogin)}
        className={cn(
          'space-y-4 text-left transition-transform',
          serverError && 'animate-shake'
        )}
        noValidate
      >
        {showDirectLoginBanner && (
          <div
            role="status"
            className="p-3 rounded-lg bg-amber-500/15 border border-amber-500 text-amber-950 text-xs font-semibold flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>Direct sign-in is on. Deploy the Edge Functions and turn this off.</span>
          </div>
        )}

        <div>
          <h2 className="text-[20px] font-extrabold text-ink-900 tracking-tight">
            Institutional Sign In
          </h2>
          <p className="text-[13px] text-ink-500 mt-1">
            Access mark entry, approvals, and performance analytics.
          </p>
        </div>

        {serverError && (
          <div
            role="alert"
            className="p-3 rounded-md bg-danger-500/10 border border-danger-500/30 text-danger-700 text-[13px] leading-[18px] flex flex-col gap-1.5"
          >
            <div className="flex items-center gap-2 font-semibold">
              <Mail className="h-4 w-4 shrink-0 text-danger-600" />
              <span>{serverError}</span>
            </div>
            {errorCode === 'ACTIVATION_REQUIRED' && (
              <p className="text-[12px] text-ink-700 pl-6">
                Your account is ready for activation.{' '}
                <Link
                  to="/activate"
                  className="font-bold text-primary-700 underline hover:text-primary-800"
                >
                  Activate your account now
                </Link>{' '}
                using your registered mobile number.
              </p>
            )}
          </div>
        )}

        <Input
          label="Institutional ID, Email, or Username"
          placeholder="e.g. faculty@klecollege.edu.in or 9845012345"
          required
          autoComplete="username"
          leftIcon={<Mail className="h-4 w-4" />}
          error={errors.identifier?.message}
          {...register('identifier')}
        />

        <Input
          label="Password"
          type={showPwd ? 'text' : 'password'}
          placeholder="Enter your account password"
          required
          autoComplete="current-password"
          leftIcon={<Lock className="h-4 w-4" />}
          error={errors.password?.message}
          {...register('password')}
          rightElement={
            <button
              type="button"
              onClick={() => setShowPwd((prev) => !prev)}
              aria-label={showPwd ? 'Hide password' : 'Show password'}
              className="p-1 text-ink-500 hover:text-ink-900 cursor-pointer"
            >
              {showPwd ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          }
        />

        <div className="flex items-center justify-between text-[13px]">
          <Checkbox
            label="Remember me"
            checked={rememberMeChecked}
            onChange={(val) => setValue('rememberMe', val)}
          />
          <Link
            to="/forgot-password"
            className="font-bold text-primary-700 hover:underline whitespace-nowrap"
          >
            Forgot password?
          </Link>
        </div>

        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={isSubmitting}
          disabled={lockSeconds > 0}
        >
          {lockSeconds > 0 ? `Locked (${lockSeconds}s)` : 'Sign in'}
        </Button>

        <div className="flex flex-col items-center gap-1 text-[13px] text-ink-500">
          <p>
            Faculty or staff?{' '}
            <Link
              to="/activate"
              className="font-bold text-primary-700 hover:underline"
            >
              Activate your account
            </Link>
          </p>
          {setupAvailable && (
            <p>
              <Link
                to="/setup"
                className="font-bold text-primary-700 hover:underline"
              >
                First-time setup
              </Link>
            </p>
          )}
        </div>

        {(connectionStatus === 'connected' || showDiagnosticsLink) && (
          <div className="pt-2 border-t border-[#ECECEC] flex flex-col items-center gap-1 text-[11px] text-ink-500 font-mono">
            {connectionStatus === 'connected' && (
              <p>Connected to Supabase: {env.projectHost}</p>
            )}
            {showDiagnosticsLink && (
              <Link
                to="/diagnostics"
                className="inline-flex items-center gap-1 text-primary-700 hover:underline font-sans text-xs mt-0.5"
              >
                <Database className="w-3 h-3" />
                System Diagnostics
              </Link>
            )}
          </div>
        )}
      </form>
    </AuthLayout>
  );
};

import React, { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ChevronLeft, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button, Input } from '@/src/components/ui';
import { AuthServiceError, authService } from '@/src/services/authService';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import { AuthLayout } from '../components/AuthLayout';

const verifySchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
});

type VerifyValues = z.infer<typeof verifySchema>;

interface LoginVerifyState {
  challengeId: number;
  channel: 'EMAIL' | 'SMS';
  maskedDestination: string;
  expiresInSec?: number;
  resendCooldownSec?: number;
  attemptsRemaining?: number;
  demoCode?: string;
  rememberMe?: boolean;
  fromPath?: string;
}

export const LoginVerifyPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const setSessionUser = useAuthStore((s) => s.setSessionUser);
  const addToast = useUiStore((s) => s.addToast);

  const state = (location.state as LoginVerifyState | null) ?? null;

  const [serverError, setServerError] = useState('');
  const [resendCooldown, setResendCooldown] = useState<number>(
    state?.resendCooldownSec ?? 60
  );
  const [attemptsRemaining, setAttemptsRemaining] = useState<number>(
    state?.attemptsRemaining ?? 5
  );
  const [demoCode, setDemoCode] = useState<string | undefined>(state?.demoCode);
  const [resending, setResending] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<VerifyValues>({
    resolver: zodResolver(verifySchema),
    defaultValues: { code: '' },
  });

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown]);

  if (!state?.challengeId) {
    return <Navigate to="/login" replace />;
  }

  const onSubmit = async (values: VerifyValues) => {
    setServerError('');
    try {
      const res = await authService.verifyLoginOtp(
        state.challengeId,
        values.code,
        state.rememberMe ?? true
      );
      setSessionUser(res.user, res.token);
      addToast({
        title: `Welcome, ${res.user.fullName}`,
        variant: 'success',
      });
      navigate(state.fromPath || '/dashboard', { replace: true });
    } catch (err) {
      if (err instanceof AuthServiceError && typeof err.attemptsRemaining === 'number') {
        setAttemptsRemaining(err.attemptsRemaining);
      }
      setServerError(
        err instanceof Error ? err.message : 'Unable to verify code.'
      );
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || resending) return;
    setServerError('');
    setResending(true);
    try {
      const res = await authService.resendOtp(state.challengeId);
      setResendCooldown(res.resendCooldownSec);
      if (typeof res.attemptsRemaining === 'number') {
        setAttemptsRemaining(res.attemptsRemaining);
      }
      if (res.demoCode) {
        setDemoCode(res.demoCode);
      }
      addToast({
        title: 'Verification code resent',
        description: `Sent to ${state.maskedDestination}.`,
        variant: 'info',
      });
    } catch (err) {
      if (err instanceof AuthServiceError && err.retryAfterSeconds) {
        setResendCooldown(err.retryAfterSeconds);
      }
      setServerError(
        err instanceof Error ? err.message : 'Unable to resend verification code.'
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-[13px] font-bold text-ink-500 hover:text-ink-900"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>Back to sign in</span>
        </Link>

        <div className="flex items-center gap-2 text-primary-700">
          <ShieldCheck className="h-5 w-5" />
          <span className="text-[12px] font-bold uppercase tracking-[0.06em]">
            Sign-in Verification
          </span>
        </div>

        <div>
          <h2 className="text-[22px] leading-[28px] font-extrabold text-ink-900">
            Enter verification code
          </h2>
          <p className="text-[13px] text-ink-500 mt-1">
            We sent a 6-digit verification code via{' '}
            <strong className="text-ink-900">
              {state.channel === 'SMS' ? 'SMS' : 'Email'}
            </strong>{' '}
            to <strong className="text-ink-900">{state.maskedDestination}</strong>.
          </p>
        </div>

        {demoCode && (
          <div className="p-3 rounded-[12px] bg-[#FFF7EA] border border-primary-500/30 text-[13px] text-ink-900">
            <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-primary-700">
              Demo verification code (simulated)
            </p>
            <p className="text-[20px] font-extrabold tracking-[0.2em] tabular-nums mt-1">
              {demoCode}
            </p>
          </div>
        )}

        {serverError && (
          <div
            role="alert"
            className="p-3 rounded-[12px] bg-[#FDECEC] border border-[#F5CACA] text-[13px] text-danger font-bold"
          >
            {serverError}
          </div>
        )}

        <Input
          label="6-Digit Code"
          required
          maxLength={6}
          inputMode="numeric"
          autoComplete="one-time-code"
          leftIcon={<Lock className="h-4 w-4" />}
          placeholder="123456"
          helperText={`Attempts remaining: ${attemptsRemaining}`}
          error={errors.code?.message}
          {...register('code')}
        />

        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={isSubmitting}
          disabled={attemptsRemaining <= 0}
        >
          Verify and sign in
        </Button>

        <div className="flex items-center justify-between pt-1 text-[13px]">
          <span className="text-ink-500">
            {resendCooldown > 0
              ? `Resend available in ${resendCooldown}s`
              : 'Did not receive the code?'}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={resendCooldown > 0}
            loading={resending}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={handleResend}
          >
            Resend code
          </Button>
        </div>
      </form>
    </AuthLayout>
  );
};

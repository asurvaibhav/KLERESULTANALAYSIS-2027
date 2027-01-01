import React, { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ChevronLeft, Eye, EyeOff, Lock, RefreshCw } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button, Input } from '@/src/components/ui';
import { AuthServiceError, authService } from '@/src/services/authService';
import { useUiStore } from '@/src/store/uiStore';
import { AuthLayout } from '../components/AuthLayout';
import {
  evaluatePasswordStrength,
  PasswordStrength,
} from '../components/PasswordStrength';

const otpSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
});

const newPasswordSchema = z
  .object({
    newPassword: z
      .string()
      .refine(
        (p) => evaluatePasswordStrength(p).passed === 5,
        'Password must satisfy all 5 security rules.'
      ),
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

type OtpValues = z.infer<typeof otpSchema>;
type NewPwdValues = z.infer<typeof newPasswordSchema>;

interface ResetRouteState {
  challengeId: number;
  channel: 'EMAIL' | 'SMS';
  maskedDestination: string;
  identifier?: string;
  expiresInSec?: number;
  resendCooldownSec?: number;
  attemptsRemaining?: number;
  demoCode?: string;
}

export const ResetPasswordPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const addToast = useUiStore((s) => s.addToast);

  const state = (location.state as ResetRouteState | null) ?? null;

  const [showPwd, setShowPwd] = useState(false);
  const [serverError, setServerError] = useState('');
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState<number>(
    state?.resendCooldownSec ?? 60
  );
  const [attemptsRemaining, setAttemptsRemaining] = useState<number>(
    state?.attemptsRemaining ?? 5
  );
  const [demoCode, setDemoCode] = useState<string | undefined>(state?.demoCode);
  const [resending, setResending] = useState(false);

  const otpForm = useForm<OtpValues>({
    resolver: zodResolver(otpSchema),
    defaultValues: { code: '' },
  });

  const pwdForm = useForm<NewPwdValues>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });

  const watchedPassword = pwdForm.watch('newPassword');

  useEffect(() => {
    if (resendCooldown <= 0 || resetToken) return;
    const id = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown, resetToken]);

  if (!state?.challengeId) {
    return <Navigate to="/forgot-password" replace />;
  }

  const onVerifyOtp = async (values: OtpValues) => {
    setServerError('');
    try {
      const res = await authService.verifyForgotPasswordOtp(
        state.challengeId,
        values.code
      );
      setResetToken(res.resetToken);
    } catch (err) {
      if (err instanceof AuthServiceError && typeof err.attemptsRemaining === 'number') {
        setAttemptsRemaining(err.attemptsRemaining);
      }
      setServerError(
        err instanceof Error ? err.message : 'Unable to verify code.'
      );
    }
  };

  const onResetPassword = async (values: NewPwdValues) => {
    if (!resetToken) return;
    setServerError('');
    try {
      const res = await authService.resetPassword(resetToken, values.newPassword);
      addToast({
        title: 'Password reset',
        description: res.message,
        variant: 'success',
      });
      navigate('/login', { replace: true });
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'Unable to reset password.'
      );
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || resending) return;
    setServerError('');
    setResending(true);
    try {
      const res = await authService.resendOtp(state.challengeId, {
        purpose: 'PASSWORD_RESET',
        identifier: state.identifier,
        channel: state.channel,
      });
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
      <div className="space-y-4">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-[13px] font-bold text-ink-500 hover:text-ink-900"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>Back to sign in</span>
        </Link>

        <div>
          <h2 className="text-[22px] leading-[28px] font-extrabold text-ink-900">
            Reset password
          </h2>
          <p className="text-[13px] text-ink-500 mt-1">
            {resetToken
              ? 'Choose a strong new password for your account.'
              : `Enter the 6-digit verification code sent via ${state.channel} to ${state.maskedDestination}.`}
          </p>
        </div>

        {serverError && (
          <div
            role="alert"
            className="p-3 rounded-[12px] bg-[#FDECEC] border border-[#F5CACA] text-[13px] text-danger font-bold"
          >
            {serverError}
          </div>
        )}

        {!resetToken ? (
          <form
            onSubmit={otpForm.handleSubmit(onVerifyOtp)}
            className="space-y-4"
            noValidate
          >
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

            <Input
              label="6-Digit Verification Code"
              required
              maxLength={6}
              inputMode="numeric"
              leftIcon={<Lock className="h-4 w-4" />}
              placeholder="123456"
              helperText={`Attempts remaining: ${attemptsRemaining}`}
              error={otpForm.formState.errors.code?.message}
              {...otpForm.register('code')}
            />

            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={otpForm.formState.isSubmitting}
              disabled={attemptsRemaining <= 0}
            >
              Verify code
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
        ) : (
          <form
            onSubmit={pwdForm.handleSubmit(onResetPassword)}
            className="space-y-4"
            noValidate
          >
            <div>
              <Input
                label="New Password"
                type={showPwd ? 'text' : 'password'}
                required
                leftIcon={<Lock className="h-4 w-4" />}
                error={pwdForm.formState.errors.newPassword?.message}
                {...pwdForm.register('newPassword')}
                rightElement={
                  <button
                    type="button"
                    onClick={() => setShowPwd((p) => !p)}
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
              <PasswordStrength password={watchedPassword} />
            </div>

            <Input
              label="Confirm New Password"
              type={showPwd ? 'text' : 'password'}
              required
              leftIcon={<Lock className="h-4 w-4" />}
              error={pwdForm.formState.errors.confirmPassword?.message}
              {...pwdForm.register('confirmPassword')}
            />

            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={pwdForm.formState.isSubmitting}
            >
              Update password
            </Button>
          </form>
        )}
      </div>
    </AuthLayout>
  );
};

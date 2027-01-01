import React, { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button, Input } from '@/src/components/ui';
import { authService } from '@/src/services/authService';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import type { AuthUser } from '@/src/types';
import { AuthLayout } from '../components/AuthLayout';
import {
  evaluatePasswordStrength,
  PasswordStrength,
} from '../components/PasswordStrength';

const setPwdSchema = z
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

type SetPwdValues = z.infer<typeof setPwdSchema>;

interface SetPasswordRouteState {
  changePasswordToken?: string;
  user?: AuthUser;
}

export const SetPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isAuthenticated, hydrated, setSessionUser } = useAuthStore();
  const addToast = useUiStore((s) => s.addToast);

  const routeState = (location.state as SetPasswordRouteState | null) ?? null;
  const targetUser = routeState?.user ?? user;
  const changePasswordToken = routeState?.changePasswordToken;

  const [showPwd, setShowPwd] = useState(false);
  const [serverError, setServerError] = useState('');

  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SetPwdValues>({
    resolver: zodResolver(setPwdSchema),
    defaultValues: {
      newPassword: '',
      confirmPassword: '',
    },
  });

  const watchedPassword = watch('newPassword');

  if (!hydrated) return null;

  const hasValidTokenState = Boolean(changePasswordToken && targetUser);
  const hasAuthenticatedForceChange = Boolean(
    isAuthenticated && user && user.mustChangePassword
  );

  if (!hasValidTokenState && !hasAuthenticatedForceChange) {
    if (isAuthenticated && user && !user.mustChangePassword) {
      return <Navigate to="/dashboard" replace />;
    }
    return <Navigate to="/login" replace />;
  }

  const onSubmit = async (values: SetPwdValues) => {
    setServerError('');
    try {
      const res = await authService.setInitialPassword({
        userId: targetUser?.id,
        changePasswordToken,
        newPassword: values.newPassword,
      });
      setSessionUser(res.user, res.token);
      addToast({
        title: 'Password saved',
        description: 'Your account is ready to use.',
        variant: 'success',
      });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'Unable to update password.'
      );
    }
  };

  return (
    <AuthLayout>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div className="flex items-center gap-2.5 text-primary-700">
          <ShieldCheck className="h-5 w-5" />
          <span className="text-[12px] font-bold uppercase tracking-[0.06em]">
            First-Time Security Setup
          </span>
        </div>

        <div>
          <h2 className="text-[22px] leading-[28px] font-extrabold text-ink-900">
            Set your password
          </h2>
          <p className="text-[13px] text-ink-500 mt-1">
            Signed in as{' '}
            <strong className="text-ink-900">
              {targetUser?.fullName ?? 'User'}
            </strong>
            . Choose a personal password before entering the portal.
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

        <div>
          <Input
            label="New Password"
            type={showPwd ? 'text' : 'password'}
            required
            leftIcon={<Lock className="h-4 w-4" />}
            error={errors.newPassword?.message}
            {...register('newPassword')}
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
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />

        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={isSubmitting}
        >
          Save password and continue
        </Button>
      </form>
    </AuthLayout>
  );
};

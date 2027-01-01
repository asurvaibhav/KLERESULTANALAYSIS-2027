import React, { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Smartphone,
  User,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button, Input } from '@/src/components/ui';
import { isValidIndianPhone, normalizeIndianPhone } from '@/src/lib/academic';
import { authService } from '@/src/services/authService';
import { AuthLayout } from '../components/AuthLayout';
import {
  PasswordStrength,
  evaluatePasswordStrength,
} from '../components/PasswordStrength';

const setupSchema = z
  .object({
    setupCode: z
      .string()
      .trim()
      .min(1, 'Enter the one-time setup code.'),
    fullName: z
      .string()
      .trim()
      .min(2, 'Enter a full name (at least 2 characters).')
      .max(160, 'Full name must be 160 characters or fewer.'),
    email: z
      .string()
      .trim()
      .email('Enter a valid institutional email address.')
      .max(160, 'Email must be 160 characters or fewer.'),
    mobile: z
      .string()
      .trim()
      .refine(
        isValidIndianPhone,
        'Enter a valid 10-digit Indian mobile number (+91).'
      ),
    password: z
      .string()
      .max(128, 'Password must be 128 characters or fewer.')
      .refine(
        (p) => evaluatePasswordStrength(p).passed === 5,
        'Password must satisfy all 5 security rules.'
      ),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

type SetupFormValues = z.infer<typeof setupSchema>;

type AvailabilityState = 'checking' | 'available' | 'unavailable';

export const SetupPage: React.FC = () => {
  const navigate = useNavigate();
  const [availability, setAvailability] = useState<AvailabilityState>('checking');
  const [showSetupCode, setShowSetupCode] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [serverError, setServerError] = useState('');
  const [createdEmail, setCreatedEmail] = useState<string | null>(null);

  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SetupFormValues>({
    resolver: zodResolver(setupSchema),
    defaultValues: {
      setupCode: '',
      fullName: '',
      email: '',
      mobile: '',
      password: '',
      confirmPassword: '',
    },
  });

  const watchedPassword = watch('password');

  useEffect(() => {
    let active = true;
    authService
      .getPublicConfig()
      .then((cfg) => {
        if (!active) return;
        setAvailability(cfg.setupAvailable ? 'available' : 'unavailable');
      })
      .catch(() => {
        if (!active) return;
        setAvailability('unavailable');
      });
    return () => {
      active = false;
    };
  }, []);

  if (availability === 'checking') {
    return (
      <AuthLayout>
        <div className="py-8 text-center space-y-2">
          <p className="text-[14px] font-semibold text-ink-900">
            Checking setup availability...
          </p>
          <p className="text-[12px] text-ink-500">
            Please wait while we verify whether initial setup is open.
          </p>
        </div>
      </AuthLayout>
    );
  }

  if (availability === 'unavailable' && createdEmail === null) {
    return <Navigate to="/login" replace />;
  }

  if (createdEmail !== null) {
    return (
      <AuthLayout>
        <div className="space-y-5 text-left">
          <div className="flex items-start gap-3">
            <CheckCircle2
              className="h-6 w-6 text-success shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-[20px] font-extrabold text-ink-900 tracking-tight">
                Super Admin created
              </h2>
              <p className="text-[13px] text-ink-500 mt-1">
                First-run setup is now closed. Sign in with{' '}
                <span className="font-semibold text-ink-900">{createdEmail}</span>{' '}
                to begin managing the portal.
              </p>
            </div>
          </div>

          <Button
            type="button"
            size="lg"
            className="w-full"
            onClick={() => navigate('/login', { replace: true })}
          >
            Go to sign in
          </Button>
        </div>
      </AuthLayout>
    );
  }

  const onSubmit = async (values: SetupFormValues) => {
    setServerError('');
    const normalizedPhone = normalizeIndianPhone(values.mobile);
    if (!normalizedPhone) {
      setServerError('Enter a valid 10-digit Indian mobile number (+91).');
      return;
    }

    try {
      const result = await authService.bootstrapSuperAdmin({
        setupCode: values.setupCode,
        fullName: values.fullName,
        email: values.email,
        phone: normalizedPhone,
        password: values.password,
      });
      setCreatedEmail(result.user.email);
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'Setup is not available.'
      );
    }
  };

  return (
    <AuthLayout>
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="space-y-4 text-left"
        noValidate
      >
        <div>
          <h2 className="text-[20px] font-extrabold text-ink-900 tracking-tight">
            First-Time Super Admin Setup
          </h2>
          <p className="text-[13px] text-ink-500 mt-1">
            Create the initial Super Admin account. This page closes permanently once setup completes.
          </p>
        </div>

        {serverError && (
          <div
            role="alert"
            className="p-3 rounded-md bg-danger-500/10 border border-danger-500/30 text-danger-700 text-[13px] leading-[18px] flex items-center gap-2 font-semibold"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-danger-600" />
            <span>{serverError}</span>
          </div>
        )}

        <Input
          label="Setup code"
          type={showSetupCode ? 'text' : 'password'}
          placeholder="Enter server-configured setup code"
          required
          autoComplete="off"
          leftIcon={<KeyRound className="h-4 w-4" />}
          error={errors.setupCode?.message}
          {...register('setupCode')}
          rightElement={
            <button
              type="button"
              onClick={() => setShowSetupCode((prev) => !prev)}
              aria-label={showSetupCode ? 'Hide setup code' : 'Show setup code'}
              className="p-1 text-ink-500 hover:text-ink-900 cursor-pointer"
            >
              {showSetupCode ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          }
        />

        <Input
          label="Full name"
          placeholder="Dr. Full Name"
          required
          autoComplete="name"
          leftIcon={<User className="h-4 w-4" />}
          error={errors.fullName?.message}
          {...register('fullName')}
        />

        <Input
          label="Institutional email"
          type="email"
          placeholder="admin@college.edu.in"
          required
          autoComplete="email"
          leftIcon={<Mail className="h-4 w-4" />}
          error={errors.email?.message}
          {...register('email')}
        />

        <Input
          label="Mobile number (+91)"
          type="tel"
          inputMode="numeric"
          placeholder="9845012345"
          required
          autoComplete="tel"
          leftIcon={<Smartphone className="h-4 w-4" />}
          error={errors.mobile?.message}
          helperText="Enter a 10-digit Indian mobile number (+91 will be applied automatically)."
          {...register('mobile')}
        />

        <Input
          label="Password"
          type={showPassword ? 'text' : 'password'}
          placeholder="Create a strong password"
          required
          autoComplete="new-password"
          leftIcon={<Lock className="h-4 w-4" />}
          error={errors.password?.message}
          {...register('password')}
          rightElement={
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="p-1 text-ink-500 hover:text-ink-900 cursor-pointer"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          }
        />

        <PasswordStrength password={watchedPassword} />

        <Input
          label="Confirm password"
          type={showConfirmPassword ? 'text' : 'password'}
          placeholder="Re-enter your password"
          required
          autoComplete="new-password"
          leftIcon={<Lock className="h-4 w-4" />}
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
          rightElement={
            <button
              type="button"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={
                showConfirmPassword
                  ? 'Hide confirm password'
                  : 'Show confirm password'
              }
              className="p-1 text-ink-500 hover:text-ink-900 cursor-pointer"
            >
              {showConfirmPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          }
        />

        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={isSubmitting}
        >
          Create Super Admin
        </Button>

        <div className="pt-2 text-center text-[13px] text-ink-500">
          <Link
            to="/login"
            className="font-bold text-primary-700 hover:underline"
          >
            Back to sign in
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
};

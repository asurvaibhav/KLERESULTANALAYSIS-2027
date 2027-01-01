import React, { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, ChevronLeft, Mail, Phone, User } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button, Input } from '@/src/components/ui';
import { isValidIndianPhone } from '@/src/lib/academic';
import { cn } from '@/src/lib/format';
import {
  authService,
  type ForgotPasswordResponse,
} from '@/src/services/authService';
import { AuthLayout } from '../components/AuthLayout';

const forgotSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, 'Enter your institutional email or mobile number.')
    .refine((v) => {
      if (v.includes('@')) {
        return z.string().email().safeParse(v).success;
      }
      return isValidIndianPhone(v) || v.length >= 3;
    }, 'Enter a valid email address or 10-digit Indian mobile number.'),
});

type ForgotValues = z.infer<typeof forgotSchema>;

export const ForgotPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const [channel, setChannel] = useState<'EMAIL' | 'SMS'>('EMAIL');
  const [submittedIdentifier, setSubmittedIdentifier] = useState('');
  const [serverError, setServerError] = useState('');
  const [sentResult, setSentResult] = useState<ForgotPasswordResponse | null>(
    null
  );

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotValues>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { identifier: '' },
  });

  const onSubmit = async (values: ForgotValues) => {
    setServerError('');
    try {
      const cleanedIdentifier = values.identifier.trim();
      const res = await authService.forgotPassword(cleanedIdentifier, channel);
      setSubmittedIdentifier(cleanedIdentifier);
      setSentResult(res);
    } catch (err) {
      setServerError(
        err instanceof Error
          ? err.message
          : 'Unable to process password reset request.'
      );
    }
  };

  const handleProceedToReset = () => {
    if (!sentResult) return;
    navigate('/reset-password', {
      state: {
        challengeId: sentResult.challengeId,
        channel: sentResult.channel,
        maskedDestination: sentResult.maskedDestination,
        identifier: submittedIdentifier,
        expiresInSec: sentResult.expiresInSec,
        resendCooldownSec: sentResult.resendCooldownSec,
        attemptsRemaining: sentResult.attemptsRemaining,
        demoCode: sentResult.demoCode,
      },
    });
  };

  return (
    <AuthLayout>
      <div className="space-y-5">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-[13px] font-bold text-ink-500 hover:text-ink-900"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>Back to sign in</span>
        </Link>

        <div>
          <h2 className="text-[22px] leading-[28px] font-extrabold text-ink-900">
            Forgot password
          </h2>
          <p className="text-[13px] text-ink-500 mt-1">
            Enter your email or mobile number and choose how to receive your 6-digit verification code.
          </p>
        </div>

        {sentResult ? (
          <div className="space-y-4">
            <div
              role="status"
              className="p-3.5 rounded-[12px] bg-[#E8F7EE] border border-[#BFE7CE] text-[13px] text-[#1D7340] flex items-start gap-2.5"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p>{sentResult.message}</p>
                <p className="text-[12px] mt-1 font-bold">
                  Destination: {sentResult.maskedDestination} ({sentResult.channel})
                </p>
              </div>
            </div>

            {sentResult.demoCode && (
              <div className="p-3 rounded-[12px] bg-[#FFF7EA] border border-primary-500/30 text-[13px] text-ink-900">
                <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-primary-700">
                  Demo verification code (simulated)
                </p>
                <p className="text-[20px] font-extrabold tracking-[0.2em] tabular-nums mt-1">
                  {sentResult.demoCode}
                </p>
              </div>
            )}

            <Button
              type="button"
              size="lg"
              className="w-full"
              onClick={handleProceedToReset}
            >
              Enter verification code
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            {serverError && (
              <div
                role="alert"
                className="p-3 rounded-[12px] bg-[#FDECEC] border border-[#F5CACA] text-[13px] text-danger font-bold"
              >
                {serverError}
              </div>
            )}

            <div className="space-y-1.5">
              <span className="block text-[13px] font-bold text-ink-700">
                Delivery Channel
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setChannel('EMAIL')}
                  className={cn(
                    'flex items-center justify-center gap-2 h-10 rounded-[12px] border text-[13px] font-bold transition-colors cursor-pointer',
                    channel === 'EMAIL'
                      ? 'bg-[#FFF7EA] border-primary-500 text-primary-700'
                      : 'bg-white border-[#ECECEC] text-ink-700 hover:bg-[#FAFAFA]'
                  )}
                >
                  <Mail className="h-4 w-4" />
                  <span>Email</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChannel('SMS')}
                  className={cn(
                    'flex items-center justify-center gap-2 h-10 rounded-[12px] border text-[13px] font-bold transition-colors cursor-pointer',
                    channel === 'SMS'
                      ? 'bg-[#FFF7EA] border-primary-500 text-primary-700'
                      : 'bg-white border-[#ECECEC] text-ink-700 hover:bg-[#FAFAFA]'
                  )}
                >
                  <Phone className="h-4 w-4" />
                  <span>SMS</span>
                </button>
              </div>
            </div>

            <Input
              label="Email or Mobile Number"
              required
              leftIcon={<User className="h-4 w-4" />}
              placeholder="faculty@kle.edu or +919845000007"
              error={errors.identifier?.message}
              {...register('identifier')}
            />

            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={isSubmitting}
            >
              Send verification code
            </Button>
          </form>
        )}
      </div>
    </AuthLayout>
  );
};

import React, { useState, useEffect, useRef } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ChevronLeft, Eye, EyeOff, Lock, Smartphone, ShieldCheck, Mail } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button, Input } from '@/src/components/ui';
import { isValidIndianPhone, maskEmail, maskPhone } from '@/src/lib/academic';
import { authService } from '@/src/services/authService';
import { triggerActivationOtpEmail } from '@/src/services/emailApiClient';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import { AuthLayout } from '../components/AuthLayout';
import { PasswordStrength, evaluatePasswordStrength } from '../components/PasswordStrength';

const step1Schema = z.object({
  email: z.string().trim().email('Enter your registered email address.'),
  mobile: z
    .string()
    .trim()
    .refine(isValidIndianPhone, 'Enter a valid 10-digit Indian mobile number (+91).'),
  channel: z.enum(['EMAIL', 'SMS']),
});

const step3Schema = z
  .object({
    email: z.string().trim().email('Enter your registered institutional email address.'),
    tempPassword: z.string().min(1, 'Temporary password from your email is required.'),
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

type Step1Values = z.infer<typeof step1Schema>;
type Step3Values = z.infer<typeof step3Schema>;

export const ActivateAccountPage: React.FC = () => {
  const navigate = useNavigate();
  const setSessionUser = useAuthStore((s) => s.setSessionUser);
  const addToast = useUiStore((s) => s.addToast);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [selectedChannel, setSelectedChannel] = useState<'EMAIL' | 'SMS'>('EMAIL');
  const [challengeId, setChallengeId] = useState<number>(0);
  const [maskedDestination, setMaskedDestination] = useState('');
  const [demoCode, setDemoCode] = useState<string>('');
  const [verificationToken, setVerificationToken] = useState('');
  const [maskedEmailHint, setMaskedEmailHint] = useState('');

  // Step 1 state
  const [step1Loading, setStep1Loading] = useState(false);
  const [step1Error, setStep1Error] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);

  // Step 2 state
  const [otpValue, setOtpValue] = useState('');
  const [step2Loading, setStep2Loading] = useState(false);
  const [step2Error, setStep2Error] = useState('');
  const [resendCooldown, setResendCooldown] = useState(60);
  const [attemptsRemaining, setAttemptsRemaining] = useState<number | undefined>(undefined);

  // Step 3 state
  const [showTempPwd, setShowTempPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [step3Error, setStep3Error] = useState('');

  const {
    register: reg1,
    handleSubmit: handleSub1,
    setValue: setVal1,
    watch: watch1,
    formState: { errors: err1 },
  } = useForm<Step1Values>({
    resolver: zodResolver(step1Schema),
    defaultValues: { email: '', mobile: '', channel: 'EMAIL' },
  });

  const watchedChannel = watch1('channel');

  const {
    register: reg3,
    handleSubmit: handleSub3,
    watch: watch3,
    setValue: setVal3,
    formState: { errors: err3, isSubmitting: sub3 },
  } = useForm<Step3Values>({
    resolver: zodResolver(step3Schema),
    defaultValues: { email: '', tempPassword: '', newPassword: '', confirmPassword: '' },
  });

  const watchedNewPassword = watch3('newPassword');

  // Cooldown timers
  useEffect(() => {
    if (cooldownSec > 0) {
      const t = setTimeout(() => setCooldownSec((c) => c - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [cooldownSec]);

  useEffect(() => {
    if (resendCooldown > 0) {
      const t = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [resendCooldown]);

  const onSendCode = async (values: Step1Values) => {
    setStep1Error('');
    setStep2Error('');
    setOtpValue('');
    setAttemptsRemaining(undefined);
    setDemoCode('');
    setStep1Loading(true);
    try {
      const cleanedMobile = values.mobile.replace(/[\s\-()]/g, '');
      const cleanedEmail = values.email.trim().toLowerCase();
      setRegisteredEmail(cleanedEmail);
      setMobileNumber(cleanedMobile);
      setSelectedChannel(values.channel);
      const res = await authService.activateRequestOtp(cleanedMobile, {
        email: cleanedEmail,
        channel: values.channel,
      });
      setChallengeId(res.challengeId);
      const fallbackMasked =
        values.channel === 'EMAIL' ? maskEmail(cleanedEmail) : maskPhone(cleanedMobile);
      const serverMasked = res.maskedDestination ?? '';
      const looksLikePhone = /^\+?\d[\d\s*-]+$/.test(serverMasked);
      setMaskedDestination(
        values.channel === 'EMAIL' && (!serverMasked || looksLikePhone)
          ? fallbackMasked
          : serverMasked || fallbackMasked
      );
      if (res.demoCode) {
        if (values.channel === 'EMAIL') {
          const emailRes = await triggerActivationOtpEmail({
            email: cleanedEmail,
            code: res.demoCode,
            minutes: Math.max(1, Math.round((res.expiresInSec ?? 600) / 60)),
          });
          if (!emailRes.sent) {
            setDemoCode(res.demoCode);
            addToast({
              title: 'Email delivery failed',
              description: emailRes.message,
              variant: 'warning',
            });
          } else {
            addToast({
              title: 'OTP sent to your email',
              description: `Check ${cleanedEmail} (and spam folder) for your 6-digit verification code.`,
              variant: 'success',
            });
          }
        } else {
          setDemoCode(res.demoCode);
        }
      }
      setResendCooldown(res.resendCooldownSec || 60);
      setStep(2);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to send verification code.';
      if (msg.includes('try again') || msg.includes('429')) {
        setCooldownSec(42);
      }
      setStep1Error(msg);
    } finally {
      setStep1Loading(false);
    }
  };

  const handleOtpSubmit = async (codeStr: string) => {
    if (codeStr.length !== 6 || step2Loading) return;
    setStep2Error('');
    setStep2Loading(true);
    try {
      const res = await authService.activateVerifyOtp(challengeId, codeStr);
      setVerificationToken(res.verificationToken ?? res.activationToken);
      setMaskedEmailHint(res.maskedEmail ?? '');
      if (registeredEmail && !watch3('email')) {
        setVal3('email', registeredEmail);
      } else if (
        res.email &&
        res.email !== 'newuser@kle.edu' &&
        res.email !== 'user@kle.edu' &&
        !res.email.startsWith('user@') &&
        !watch3('email')
      ) {
        setVal3('email', res.email);
      }
      setStep(3);
    } catch (err: unknown) {
      const errObj = err as { message?: string; attemptsRemaining?: number };
      setStep2Error(errObj.message ?? 'Invalid or expired verification code.');
      if (typeof errObj.attemptsRemaining === 'number') {
        setAttemptsRemaining(errObj.attemptsRemaining);
      }
    } finally {
      setStep2Loading(false);
    }
  };

  const onResendCode = async () => {
    if (resendCooldown > 0) return;
    setStep2Error('');
    setOtpValue('');
    setAttemptsRemaining(undefined);
    setDemoCode('');
    try {
      const res = await authService.activateRequestOtp(mobileNumber, {
        email: registeredEmail,
        channel: selectedChannel,
      });
      setChallengeId(res.challengeId);
      if (res.demoCode) {
        if (selectedChannel === 'EMAIL') {
          const emailRes = await triggerActivationOtpEmail({
            email: registeredEmail,
            code: res.demoCode,
            minutes: Math.max(1, Math.round((res.expiresInSec ?? 600) / 60)),
          });
          if (!emailRes.sent) {
            setDemoCode(res.demoCode);
            addToast({
              title: 'Email delivery failed',
              description: emailRes.message,
              variant: 'warning',
            });
          } else {
            addToast({
              title: 'New code sent',
              description: `A fresh 6-digit OTP has been sent to ${registeredEmail}.`,
              variant: 'success',
            });
          }
        } else {
          setDemoCode(res.demoCode);
          addToast({
            title: 'New code sent',
            description: 'A fresh 6-digit OTP has been sent to your mobile number.',
            variant: 'success',
          });
        }
      } else {
        addToast({
          title: 'New code sent',
          description:
            selectedChannel === 'EMAIL'
              ? 'A fresh 6-digit OTP has been sent to your registered email address.'
              : 'A fresh 6-digit OTP has been sent to your mobile number.',
          variant: 'success',
        });
      }
      setResendCooldown(res.resendCooldownSec || 60);
    } catch (err: unknown) {
      setStep2Error(err instanceof Error ? err.message : 'Failed to resend code.');
    }
  };

  const onCompleteActivation = async (values: Step3Values) => {
    setStep3Error('');
    try {
      const res = await authService.activateComplete({
        email: values.email,
        tempPassword: values.tempPassword,
        newPassword: values.newPassword,
        verificationToken,
      });
      setSessionUser(res.user, res.token);
      addToast({
        title: 'Account activated',
        description: 'Your account is now active. Welcome to the portal.',
        variant: 'success',
      });
      navigate('/dashboard', { replace: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Activation failed.';
      setStep3Error(msg);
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
            Activate your account
          </h2>
          <p className="text-[13px] text-ink-500 mt-1">
            Verify your identity by Email or SMS OTP and set your personal password.
          </p>
        </div>

        {/* Progress indicator */}
        <div className="grid grid-cols-3 gap-2 pt-2">
          <div
            className={`h-1.5 rounded-full transition-colors ${
              step >= 1 ? 'bg-primary-600' : 'bg-ink-100'
            }`}
          />
          <div
            className={`h-1.5 rounded-full transition-colors ${
              step >= 2 ? 'bg-primary-600' : 'bg-ink-100'
            }`}
          />
          <div
            className={`h-1.5 rounded-full transition-colors ${
              step >= 3 ? 'bg-primary-600' : 'bg-ink-100'
            }`}
          />
        </div>
        <div className="flex justify-between text-[11px] font-bold text-ink-400 uppercase tracking-wider">
          <span>1. Verify Details</span>
          <span>2. Verify OTP</span>
          <span>3. Set Password</span>
        </div>

        {/* STEP 1 */}
        <form
          onSubmit={handleSub1(onSendCode)}
          hidden={step !== 1}
          className="space-y-4"
          noValidate
        >
          {step1Error && (
            <div
              role="alert"
              className="p-3 rounded-[12px] bg-[#FDECEC] border border-[#F5CACA] text-[13px] text-danger font-bold"
            >
              {step1Error}
              {cooldownSec > 0 && ` Try again in ${cooldownSec} s.`}
            </div>
          )}

          <div className="space-y-1.5">
            <Input
              label="Registered Email Address"
              type="email"
              required
              autoComplete="email"
              leftIcon={<Mail className="h-4 w-4" />}
              placeholder="name@example.edu.in"
              error={err1.email?.message}
              {...reg1('email')}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-[13px] font-bold text-ink-900">
              Registered Mobile Number <span className="text-danger">*</span>
            </label>
            <div className="flex rounded-[12px] border border-ink-200 focus-within:border-primary-600 focus-within:ring-2 focus-within:ring-primary-100 bg-white">
              <span className="inline-flex items-center px-3 bg-ink-50 text-ink-600 text-[13px] font-bold rounded-l-[11px] border-r border-ink-200">
                +91
              </span>
              <input
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                maxLength={10}
                placeholder="9845000007"
                className="w-full px-3 py-2.5 text-[14px] text-ink-900 bg-transparent focus:outline-none"
                {...reg1('mobile', {
                  onChange: (e) => {
                    const cleaned = e.target.value.replace(/\D/g, '').slice(0, 10);
                    setVal1('mobile', cleaned);
                  },
                })}
              />
            </div>
            {err1.mobile && (
              <p className="text-[12px] font-bold text-danger">{err1.mobile.message}</p>
            )}
            <p className="text-[12px] text-ink-500">
              Both must match the details registered by your administrator.
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="block text-[13px] font-bold text-ink-900">
              Receive OTP via <span className="text-danger">*</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setVal1('channel', 'EMAIL')}
                className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-[12px] border text-[13px] font-bold transition-colors cursor-pointer ${
                  watchedChannel === 'EMAIL'
                    ? 'border-primary-600 bg-primary-50 text-primary-900'
                    : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-50'
                }`}
              >
                <Mail className="h-4 w-4" />
                <span>Email</span>
              </button>
              <button
                type="button"
                onClick={() => setVal1('channel', 'SMS')}
                className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-[12px] border text-[13px] font-bold transition-colors cursor-pointer ${
                  watchedChannel === 'SMS'
                    ? 'border-primary-600 bg-primary-50 text-primary-900'
                    : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-50'
                }`}
              >
                <Smartphone className="h-4 w-4" />
                <span>Mobile (SMS)</span>
              </button>
            </div>
          </div>

          <div className="p-3 rounded-[12px] bg-primary-50 border border-primary-100 text-[13px] text-primary-900">
            {watchedChannel === 'EMAIL'
              ? 'If these details match a pending invitation, a verification code will be sent to your email address.'
              : 'If these details match a pending invitation, an SMS verification code will be sent to your mobile number.'}
          </div>

          <Button type="submit" size="lg" className="w-full" loading={step1Loading} disabled={cooldownSec > 0}>
            {cooldownSec > 0 ? `Wait ${cooldownSec}s` : 'Send code'}
          </Button>
        </form>

        {/* STEP 2 */}
        <div hidden={step !== 2} className="space-y-4">
          {step2Error && (
            <div
              role="alert"
              aria-live="assertive"
              className="p-3 rounded-[12px] bg-[#FDECEC] border border-[#F5CACA] text-[13px] text-danger font-bold"
            >
              {step2Error}
              {typeof attemptsRemaining === 'number' && ` (${attemptsRemaining} attempt(s) remaining)`}
            </div>
          )}

          <div className="p-4 rounded-[16px] bg-ink-50 border border-ink-200 space-y-1">
            <p className="text-[13px] text-ink-600 font-medium">
              Code sent via {selectedChannel === 'EMAIL' ? 'Email' : 'SMS'} to
            </p>
            <p className="text-[16px] font-extrabold text-ink-900 tracking-wide">
              {maskedDestination}
            </p>
            <button
              type="button"
              onClick={() => {
                setStep(1);
                setStep2Error('');
              }}
              className="text-[12px] font-bold text-primary-600 hover:text-primary-800 pt-1 block"
            >
              Change details
            </button>
          </div>

          {demoCode && (
            <div className="p-3 rounded-[12px] bg-[#FEF9E7] border border-[#F9E79F] text-[13px] text-[#7D6608] font-medium">
              <strong>Demo mode:</strong> {selectedChannel === 'EMAIL' ? 'Email' : 'SMS'} is not sent. Your code is <span className="font-mono font-bold tracking-wider">{demoCode}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-[13px] font-bold text-ink-900">
              Enter 6-digit verification code <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otpValue}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                setOtpValue(digits);
                if (digits.length === 6) {
                  void handleOtpSubmit(digits);
                }
              }}
              placeholder="482910"
              className="w-full px-4 py-3 text-[24px] font-mono tracking-[0.4em] text-center rounded-[12px] border border-ink-200 focus:border-primary-600 focus:ring-2 focus:ring-primary-100 bg-white"
            />
            <p className="text-[12px] text-ink-500">
              {selectedChannel === 'EMAIL'
                ? 'Did not get a code? Check that both email and mobile number match the ones registered with your administrator, or check your spam folder.'
                : 'Did not get a code? Check that both email and mobile number match the ones registered with your administrator, or ask them to resend your credentials.'}
            </p>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={onResendCode}
              disabled={resendCooldown > 0 || step2Loading}
              className="text-[13px] font-bold text-primary-600 hover:text-primary-800 disabled:text-ink-400 cursor-pointer"
            >
              {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
            </button>
            <Button
              type="button"
              size="lg"
              loading={step2Loading}
              disabled={otpValue.length !== 6}
              onClick={() => handleOtpSubmit(otpValue)}
            >
              Verify code
            </Button>
          </div>
        </div>

        {/* STEP 3 */}
        <form
          onSubmit={handleSub3(onCompleteActivation)}
          hidden={step !== 3}
          className="space-y-4"
          noValidate
        >
          {step3Error && (
            <div
              role="alert"
              className="p-3 rounded-[12px] bg-[#FDECEC] border border-[#F5CACA] text-[13px] text-danger font-bold"
            >
              {step3Error}
            </div>
          )}

          <div className="space-y-1.5">
            <Input
              label="Registered Email Address"
              required
              leftIcon={<Mail className="h-4 w-4" />}
              placeholder="faculty@kle.edu"
              error={err3.email?.message}
              {...reg3('email')}
            />
            <p className="text-[11px] text-ink-500">
              {maskedEmailHint
                ? `Invitation hint: ${maskedEmailHint}. Enter the full email address associated with your invitation.`
                : 'Must match the email address associated with your invitation.'}
            </p>
          </div>

          <div className="space-y-1.5">
            <Input
              label="Temporary Password (from email)"
              type={showTempPwd ? 'text' : 'password'}
              required
              autoComplete="off"
              leftIcon={<Lock className="h-4 w-4" />}
              placeholder="Temporary password received in your email"
              error={err3.tempPassword?.message}
              {...reg3('tempPassword')}
              rightElement={
                <button
                  type="button"
                  onClick={() => setShowTempPwd((p) => !p)}
                  aria-label={showTempPwd ? 'Hide temporary password' : 'Show temporary password'}
                  className="p-1 text-ink-500 hover:text-ink-900 cursor-pointer"
                >
                  {showTempPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
            />
          </div>

          <div>
            <Input
              label="Create New Password"
              type={showNewPwd ? 'text' : 'password'}
              required
              autoComplete="new-password"
              leftIcon={<ShieldCheck className="h-4 w-4" />}
              error={err3.newPassword?.message}
              {...reg3('newPassword')}
              rightElement={
                <button
                  type="button"
                  onClick={() => setShowNewPwd((p) => !p)}
                  aria-label={showNewPwd ? 'Hide new password' : 'Show new password'}
                  className="p-1 text-ink-500 hover:text-ink-900 cursor-pointer"
                >
                  {showNewPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
            />
            <PasswordStrength password={watchedNewPassword} />
          </div>

          <Input
            label="Confirm New Password"
            type={showNewPwd ? 'text' : 'password'}
            required
            autoComplete="new-password"
            leftIcon={<ShieldCheck className="h-4 w-4" />}
            error={err3.confirmPassword?.message}
            {...reg3('confirmPassword')}
          />

          <Button type="submit" size="lg" className="w-full" loading={sub3}>
            Activate and sign in
          </Button>
        </form>
      </div>
    </AuthLayout>
  );
};

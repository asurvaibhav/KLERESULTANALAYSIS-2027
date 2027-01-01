import { z } from 'zod';
import { isValidIndianPhone } from '../../utils/security.js';

export const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password cannot exceed 128 characters.')
  .regex(/[A-Z]/, 'Include at least one uppercase letter.')
  .regex(/[a-z]/, 'Include at least one lowercase letter.')
  .regex(/[0-9]/, 'Include at least one digit.')
  .regex(/[^A-Za-z0-9]/, 'Include at least one special character.');

export const signupSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required.').max(160),
  email: z.string().trim().email('Enter a valid email address.').max(160),
  phone: z
    .string()
    .trim()
    .refine(isValidIndianPhone, 'Enter a valid 10-digit Indian mobile number.'),
  employeeCode: z.string().trim().max(40).optional().default(''),
  role: z.enum(['COLLEGE_ADMIN', 'SUPER_ADMIN'], {
    errorMap: () => ({
      message: 'Only College Admin or Super Admin accounts can be registered here.',
    }),
  }),
  collegeId: z.coerce.number().int().positive().optional(),
  courseId: z.coerce.number().int().positive().optional(),
  password: strongPasswordSchema,
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(2, 'Email or mobile number is required.').max(160),
  password: z.string().min(1, 'Password is required.').max(128),
});

export const verifyLoginOtpSchema = z.object({
  challengeId: z.coerce.number().int().positive(),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
});

export const resendOtpSchema = z.object({
  challengeId: z.coerce.number().int().positive(),
});

export const activateRequestOtpSchema = z.object({
  mobile: z
    .string()
    .trim()
    .refine(isValidIndianPhone, 'Enter a valid 10-digit Indian mobile number.'),
});

export const activateVerifyOtpSchema = z.object({
  challengeId: z.coerce.number().int().nonnegative(),
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP code.'),
});

export const activateCompleteSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(160),
  tempPassword: z.string().min(1, 'Temporary password from email is required.').max(128),
  newPassword: strongPasswordSchema,
  verificationToken: z.string().min(10, 'Verification token is required.'),
});

export const setPasswordSchema = z.object({
  changePasswordToken: z.string().min(16).optional(),
  currentPassword: z.string().optional(),
  newPassword: strongPasswordSchema,
});

export const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or mobile number is required.').max(160),
  channel: z.enum(['EMAIL', 'SMS']),
});

export const forgotPasswordVerifySchema = z.object({
  challengeId: z.coerce.number().int().nonnegative(),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
});

export const resetPasswordSchema = z.object({
  resetToken: z.string().min(16, 'Reset token is invalid or expired.'),
  newPassword: strongPasswordSchema,
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10).optional(),
});

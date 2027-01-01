import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { authController } from './controller.js';
import {
  activateCompleteSchema,
  activateRequestOtpSchema,
  activateVerifyOtpSchema,
  forgotPasswordSchema,
  forgotPasswordVerifySchema,
  loginSchema,
  refreshSchema,
  resendOtpSchema,
  resetPasswordSchema,
  setPasswordSchema,
  signupSchema,
  verifyLoginOtpSchema,
} from './schema.js';

const isTest = env.nodeEnv === 'test';

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTest ? 200 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many sign-in attempts. Please wait a minute and try again.',
    },
  },
});

const verifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTest ? 200 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many verification attempts. Please wait a minute and try again.',
    },
  },
});

const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: isTest ? 200 : 5,
  keyGenerator: (req) => {
    const id =
      typeof req.body?.identifier === 'string'
        ? req.body.identifier.trim().toLowerCase()
        : '';
    return `${req.ip}:${id}`;
  },
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many password reset requests. Please try again later.',
    },
  },
});

export const authRouter = Router();

authRouter.post('/signup', validate(signupSchema), authController.signup);
authRouter.post('/login', loginLimiter, validate(loginSchema), authController.login);
authRouter.post(
  '/login/verify-otp',
  verifyLimiter,
  validate(verifyLoginOtpSchema),
  authController.verifyLoginOtp
);
authRouter.post(
  '/login/resend-otp',
  verifyLimiter,
  validate(resendOtpSchema),
  authController.resendOtp
);
authRouter.post(
  '/activate/request-otp',
  verifyLimiter,
  validate(activateRequestOtpSchema),
  authController.activateRequestOtp
);
authRouter.post(
  '/activate/verify-otp',
  verifyLimiter,
  validate(activateVerifyOtpSchema),
  authController.activateVerifyOtp
);
authRouter.post(
  '/activate/complete',
  verifyLimiter,
  validate(activateCompleteSchema),
  authController.activateComplete
);
authRouter.post(
  '/activate',
  verifyLimiter,
  validate(activateCompleteSchema),
  authController.activate
);
authRouter.post(
  '/set-password',
  (req, res, next) => {
    if (req.headers.authorization?.startsWith('Bearer ')) {
      authenticate(req, res, next);
      return;
    }
    next();
  },
  validate(setPasswordSchema),
  authController.setPassword
);
authRouter.post(
  '/forgot-password',
  forgotPasswordLimiter,
  validate(forgotPasswordSchema),
  authController.forgotPassword
);
authRouter.post(
  '/forgot-password/verify',
  verifyLimiter,
  validate(forgotPasswordVerifySchema),
  authController.verifyForgotPasswordOtp
);
authRouter.post(
  '/reset-password',
  verifyLimiter,
  validate(resetPasswordSchema),
  authController.resetPassword
);
authRouter.post('/refresh', validate(refreshSchema), authController.refresh);
authRouter.post(
  '/logout',
  (req, res, next) => {
    if (req.headers.authorization?.startsWith('Bearer ')) {
      authenticate(req, res, next);
      return;
    }
    next();
  },
  authController.logout
);

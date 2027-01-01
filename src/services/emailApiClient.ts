import { getActiveAccessToken } from '@/src/services/supabase/supabaseClient';

export interface EmailApiResponse {
  sent: boolean;
  message: string;
  messageId?: string;
}

export interface FacultyInviteEmailRequest {
  userId: string;
  temporaryPassword: string;
}

export interface ActivationOtpEmailRequest {
  email: string;
  code: string;
  minutes?: number;
}

export async function triggerActivationOtpEmail(
  payload: ActivationOtpEmailRequest
): Promise<EmailApiResponse> {
  try {
    const res = await fetch('/api/email/activation-otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: payload.email.trim().toLowerCase(),
        code: payload.code.trim(),
        minutes: payload.minutes ?? 10,
      }),
    });

    const data = (await res.json().catch(() => null)) as EmailApiResponse | null;
    if (!res.ok || !data) {
      return {
        sent: false,
        message: data?.message ?? 'OTP email could not be sent right now.',
      };
    }
    return data;
  } catch {
    return {
      sent: false,
      message: 'Email server could not be reached.',
    };
  }
}

export async function triggerFacultyInviteEmail(
  payload: FacultyInviteEmailRequest
): Promise<EmailApiResponse> {
  try {
    const token = await getActiveAccessToken();
    if (!token) {
      return {
        sent: false,
        message: 'Onboarding email skipped: no active admin session token.',
      };
    }

    const res = await fetch('/api/email/faculty-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        userId: payload.userId,
        temporaryPassword: payload.temporaryPassword,
      }),
    });

    const data = (await res.json().catch(() => null)) as EmailApiResponse | null;
    if (!res.ok || !data) {
      return {
        sent: false,
        message: data?.message ?? 'Email could not be sent right now. The user account was still created.',
      };
    }
    return data;
  } catch {
    return {
      sent: false,
      message: 'Email server could not be reached. The user account was still created.',
    };
  }
}

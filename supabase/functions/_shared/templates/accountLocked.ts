import {
  buildAppUrl,
  escapeHtml,
  wrapEmailLayout,
  type RenderedEmailTemplate,
} from './escapeHtml.ts';

export function renderAccountLockedEmail(input: {
  fullName: string;
  lockMinutes: number;
  lockedUntilIso: string;
  appPublicUrl: string;
}): RenderedEmailTemplate {
  const loginUrl = buildAppUrl(input.appPublicUrl, '/login');
  const safeName = escapeHtml(input.fullName);
  const safeMin = escapeHtml(String(input.lockMinutes));
  const safeUntil = escapeHtml(input.lockedUntilIso);
  const safeUrl = escapeHtml(loginUrl);

  const subject = 'Security Alert: Account Temporarily Locked — KLE College Result System';

  const html = wrapEmailLayout({
    title: 'Account Temporarily Locked',
    bodyHtml: `
      <p style="margin:0 0 12px;">Hello <strong>${safeName}</strong>,</p>
      <p style="margin:0 0 14px;">Multiple unsuccessful sign-in attempts were detected on your account. For your protection, sign-in is temporarily locked for <strong>${safeMin} minutes</strong> (until ${safeUntil}).</p>
      <p style="margin:0 0 16px;">If this was you, please wait for the lock period to expire before signing in at <a href="${safeUrl}" style="color:#B45309;">${safeUrl}</a>, or contact your College Admin to unlock your account.</p>
      <p style="margin:0;font-size:13px;color:#6B7280;">If you did not attempt to sign in, reset your password after unlocking your account.</p>
    `,
  });

  const text = [
    `Hello ${input.fullName},`,
    '',
    `Your account was temporarily locked for ${input.lockMinutes} minutes (until ${input.lockedUntilIso}) due to multiple failed sign-in attempts.`,
    `Portal URL: ${loginUrl}`,
    'Contact your administrator if you need immediate assistance.',
  ].join('\n');

  return { subject, html, text };
}

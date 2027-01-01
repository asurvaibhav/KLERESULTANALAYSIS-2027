import { escapeHtml } from './onboarding.js';

export function renderAccountLockedEmail(vars: {
  fullName: string;
  lockMinutes: number;
  loginUrl: string;
}) {
  const subject = 'Account temporarily locked — KLE College Result System';
  const text = [
    `Hello ${vars.fullName},`,
    '',
    `Your account was temporarily locked for ${vars.lockMinutes} minutes after repeated incorrect password attempts.`,
    'You can wait until the lock period expires or ask your College Admin to unlock your account.',
    '',
    `Portal: ${vars.loginUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; max-width: 520px; margin: 0 auto; line-height: 1.5;">
      <h2 style="color: #dc2626;">Account Temporarily Locked</h2>
      <p>Hello ${escapeHtml(vars.fullName)},</p>
      <p>Your account was locked for <strong>${vars.lockMinutes} minutes</strong> after repeated failed sign-in attempts.</p>
      <p>If this was not you, contact your College Admin to unlock your account and review recent sign-in activity.</p>
    </div>
  `.trim();

  return { subject, text, html };
}

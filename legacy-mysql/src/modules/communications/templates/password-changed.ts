import { escapeHtml } from './onboarding.js';

export function renderPasswordChangedEmail(vars: {
  fullName: string;
  changedAtIso: string;
  loginUrl: string;
}) {
  const subject = 'Your password was changed — KLE College Result System';
  const text = [
    `Hello ${vars.fullName},`,
    '',
    `Your KLE College Result System password was updated on ${vars.changedAtIso}.`,
    'All previous sessions have been signed out.',
    '',
    `Sign in: ${vars.loginUrl}`,
    'If you did not make this change, contact your College Admin immediately.',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; max-width: 520px; margin: 0 auto; line-height: 1.5;">
      <h2 style="color: #ea580c;">Password Changed</h2>
      <p>Hello ${escapeHtml(vars.fullName)},</p>
      <p>Your account password was changed on <strong>${escapeHtml(vars.changedAtIso)}</strong>. All active sessions have been signed out.</p>
      <p>If this was not you, contact your College Admin immediately.</p>
    </div>
  `.trim();

  return { subject, text, html };
}

import {
  buildAppUrl,
  escapeHtml,
  wrapEmailLayout,
  type RenderedEmailTemplate,
} from './escapeHtml.ts';

export function renderPasswordChangedEmail(input: {
  fullName: string;
  appPublicUrl: string;
  timestampIso: string;
  reason: 'activated' | 'changed' | 'reset';
}): RenderedEmailTemplate {
  const loginUrl = buildAppUrl(input.appPublicUrl, '/login');
  const safeName = escapeHtml(input.fullName);
  const safeTime = escapeHtml(input.timestampIso);
  const safeUrl = escapeHtml(loginUrl);

  const actionPhrase =
    input.reason === 'activated'
      ? 'account was activated and your password was set'
      : input.reason === 'reset'
      ? 'account password was reset'
      : 'account password was changed';

  const subject =
    input.reason === 'activated'
      ? 'Account Activated — KLE College Result System'
      : 'Password Updated — KLE College Result System';

  const html = wrapEmailLayout({
    title:
      input.reason === 'activated'
        ? 'Account Successfully Activated'
        : 'Password Updated',
    bodyHtml: `
      <p style="margin:0 0 12px;">Hello <strong>${safeName}</strong>,</p>
      <p style="margin:0 0 14px;">This is a confirmation that your ${escapeHtml(actionPhrase)} on <strong>${safeTime}</strong>.</p>
      <p style="margin:0 0 16px;">You can now sign in using your username or email address and your password at <a href="${safeUrl}" style="color:#B45309;">${safeUrl}</a>.</p>
      <p style="margin:0;font-size:13px;color:#6B7280;">If you did not perform this action, contact your College Admin or Super Admin immediately.</p>
    `,
  });

  const text = [
    `Hello ${input.fullName},`,
    '',
    `Your ${actionPhrase} on ${input.timestampIso}.`,
    `Sign in at: ${loginUrl}`,
    '',
    'If you did not perform this action, contact your administrator immediately.',
  ].join('\n');

  return { subject, html, text };
}

import { DLT_SMS_TEMPLATES } from '../providers.ts';
import {
  escapeHtml,
  wrapEmailLayout,
  type RenderedEmailTemplate,
} from './escapeHtml.ts';

export function renderTestMessageEmail(input: {
  recipientEmail: string;
  actorName: string;
  timestampIso: string;
}): RenderedEmailTemplate {
  const safeRecipient = escapeHtml(input.recipientEmail);
  const safeActor = escapeHtml(input.actorName);
  const safeTs = escapeHtml(input.timestampIso);

  const subject = 'Communication Channel Test — KLE College Result System';

  const html = wrapEmailLayout({
    title: 'Email Channel Connectivity Test',
    bodyHtml: `
      <p style="margin:0 0 12px;">This is a test email dispatched by <strong>${safeActor}</strong> to <strong>${safeRecipient}</strong>.</p>
      <p style="margin:0 0 12px;">HTTPS Email API delivery is active and properly configured.</p>
      <p style="margin:0;font-size:12px;color:#6B7280;">Timestamp: ${safeTs}</p>
    `,
  });

  const text = [
    `Test email dispatched by ${input.actorName} to ${input.recipientEmail}.`,
    'Email delivery is active.',
    `Timestamp: ${input.timestampIso}`,
  ].join('\n');

  return { subject, html, text };
}

export function renderTestMessageSmsText(timestampIso: string): string {
  return DLT_SMS_TEMPLATES.testText(timestampIso);
}

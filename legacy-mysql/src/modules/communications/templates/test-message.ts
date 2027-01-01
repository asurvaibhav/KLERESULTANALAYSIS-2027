import { escapeHtml } from './onboarding.js';

export function renderTestMessageEmail(vars: {
  senderName: string;
  sentAtIso: string;
}) {
  const subject = 'Test Email — KLE College Result System';
  const text = `This is a test email from KLE College Result System triggered by ${vars.senderName} at ${vars.sentAtIso}. SMTP delivery is working.`;
  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; max-width: 520px; margin: 0 auto; line-height: 1.5;">
      <h2 style="color: #ea580c;">Test Email Delivery</h2>
      <p>This diagnostic message was triggered by <strong>${escapeHtml(vars.senderName)}</strong> at ${escapeHtml(vars.sentAtIso)}.</p>
      <p>Your outbound SMTP configuration is working.</p>
    </div>
  `.trim();
  return { subject, text, html };
}

export function renderTestMessageSms(vars: { sentAtIso: string }): string {
  return `KLE College Result System test SMS at ${vars.sentAtIso}. Delivery configuration verified.`;
}

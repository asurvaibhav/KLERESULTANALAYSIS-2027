import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSendMail, mockCreateTransport } = vi.hoisted(() => {
  const sendMail = vi.fn();
  const createTransport = vi.fn(() => ({ sendMail }));
  return { mockSendMail: sendMail, mockCreateTransport: createTransport };
});

vi.mock('nodemailer', () => ({
  default: {
    createTransport: mockCreateTransport,
  },
}));

import {
  sendFacultyInviteEmail,
  sendOtpEmail,
} from '@/server/emailService';

describe('server/emailService', () => {
  const testAppUrl = 'https://results.kle.edu';
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.EMAIL_USER = 'noreply@kle.edu';
    process.env.EMAIL_PASS = 'Abcd1234Efgh5678';
    process.env.EMAIL_REPLY_TO = 'support@kle.edu';
    process.env.APP_PUBLIC_URL = testAppUrl;
    mockSendMail.mockResolvedValue({ messageId: '<msg-1@kle.edu>' });
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
    logSpy.mockRestore();
    warnSpy.mockRestore();
    delete process.env.EMAIL_USER;
    delete process.env.EMAIL_PASS;
    delete process.env.EMAIL_REPLY_TO;
    delete process.env.APP_PUBLIC_URL;
  });

  it('sends faculty invite email with APP_PUBLIC_URL link, exact subject, placeholders replaced, and HTML escaping', async () => {
    const tempPassword = 'Abcd1234!@#$';
    const res = await sendFacultyInviteEmail('faculty@kle.edu', {
      name: 'Prof. Asha <script>alert(1)</script>',
      createdBy: 'Admin User',
      roleAndCourse: 'Faculty — BCA',
      username: 'asha.nair',
      temporaryPassword: tempPassword,
      activationLink: `${testAppUrl}/#/activate`,
      expiry: '72 hours',
    });

    expect(res.sent).toBe(true);
    expect(mockCreateTransport).toHaveBeenCalledWith({
      service: 'gmail',
      auth: {
        user: 'noreply@kle.edu',
        pass: 'Abcd1234Efgh5678',
      },
    });
    expect(mockSendMail).toHaveBeenCalledTimes(1);
    const mail = mockSendMail.mock.calls[0][0] as Record<string, string>;
    expect(mail.from).toBe('KLE College Result System <noreply@kle.edu>');
    expect(mail.replyTo).toBe('support@kle.edu');
    expect(mail.subject).toBe('Your KLE College Result System account');
    expect(mail.html).toContain('Prof. Asha &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain(`${testAppUrl}/#/activate`);
    expect(mail.html).toContain('72 hours');
    expect(mail.html).toContain('support@kle.edu');
    expect(mail.html).not.toContain('{{{');

    const capturedLogs = [
      ...errorSpy.mock.calls,
      ...logSpy.mock.calls,
      ...warnSpy.mock.calls,
    ].flat().join(' ');
    expect(capturedLogs).not.toContain(tempPassword);
    expect(capturedLogs).not.toContain('Abcd1234Efgh5678');
  });

  it('rejects activation links that do not start with APP_PUBLIC_URL', async () => {
    const res = await sendFacultyInviteEmail('faculty@kle.edu', {
      name: 'Faculty',
      createdBy: 'Admin',
      roleAndCourse: 'Faculty',
      username: 'fac1',
      temporaryPassword: 'Abcd1234!@#$',
      activationLink: 'https://evil.example.com/#/activate',
      expiry: '72 hours',
    });

    expect(res.sent).toBe(false);
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it('rejects non-http(s) activation links without logging sensitive values', async () => {
    const res = await sendFacultyInviteEmail('faculty@kle.edu', {
      name: 'Faculty',
      createdBy: 'Admin',
      roleAndCourse: 'Faculty',
      username: 'fac1',
      temporaryPassword: 'Abcd1234!@#$',
      activationLink: 'javascript:alert(1)',
      expiry: '72 hours',
    });

    expect(res.sent).toBe(false);
    expect(mockSendMail).not.toHaveBeenCalled();
    const capturedLogs = errorSpy.mock.calls.flat().join(' ');
    expect(capturedLogs).toContain('INVALID_ACTIVATION_LINK');
    expect(capturedLogs).not.toContain('Abcd1234!@#$');
  });

  it('sends OTP email template cleanly without logging OTP code', async () => {
    const otpCode = '482910';
    const res = await sendOtpEmail('faculty@kle.edu', {
      code: otpCode,
      minutes: 10,
    });

    expect(res.sent).toBe(true);
    const mail = mockSendMail.mock.calls[0][0] as Record<string, string>;
    expect(mail.subject).toBe('Your verification code');
    expect(mail.html).toContain(otpCode);
    expect(mail.html).not.toContain('{{{');
    const capturedLogs = [
      ...errorSpy.mock.calls,
      ...logSpy.mock.calls,
      ...warnSpy.mock.calls,
    ].flat().join(' ');
    expect(capturedLogs).not.toContain(otpCode);
  });

  it('catches SMTP errors safely and logs only a static error code', async () => {
    mockSendMail.mockRejectedValueOnce(new Error('535 Auth failed for Abcd1234Efgh5678 / 482910'));
    const res = await sendOtpEmail('faculty@kle.edu', {
      code: '482910',
      minutes: 10,
    });

    expect(res.sent).toBe(false);
    expect(res.message).toMatch(/could not be sent/i);
    const capturedLogs = errorSpy.mock.calls.flat().join(' ');
    expect(capturedLogs).toContain('SMTP_DELIVERY_FAILED');
    expect(capturedLogs).not.toContain('Abcd1234Efgh5678');
    expect(capturedLogs).not.toContain('482910');
  });

  it('rebuilds transporter when EMAIL_PASS rotates to another value of the same length', async () => {
    process.env.EMAIL_PASS = 'SameLength000001';
    await sendOtpEmail('faculty@kle.edu', { code: '111222', minutes: 10 });
    const countAfterFirst = mockCreateTransport.mock.calls.length;

    process.env.EMAIL_PASS = 'SameLength000002';
    await sendOtpEmail('faculty@kle.edu', { code: '333444', minutes: 10 });
    expect(mockCreateTransport.mock.calls.length).toBe(countAfterFirst + 1);
  });

  it('returns sent: false cleanly when EMAIL_USER or EMAIL_PASS is missing', async () => {
    delete process.env.EMAIL_PASS;
    const res = await sendOtpEmail('faculty@kle.edu', {
      code: '123456',
      minutes: 10,
    });

    expect(res.sent).toBe(false);
    expect(res.message).toMatch(/not configured/i);
  });
});

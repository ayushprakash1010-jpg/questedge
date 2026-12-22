const mockResendSend = jest.fn();
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: { send: mockResendSend },
  })),
}));

const mockSgSend = jest.fn();
jest.mock('@sendgrid/mail', () => ({
  setApiKey: jest.fn(),
  send: (...args: any[]) => mockSgSend(...args),
}));

import { EmailService } from './email.service';

describe('Comms EmailService (Resend-first with SendGrid fallback)', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM_EMAIL;
    delete process.env.SENDGRID_API_KEY;
    delete process.env.SENDGRID_FROM_EMAIL;
  });

  afterAll(() => {
    process.env = origEnv;
  });

  it('prefers Resend when RESEND_API_KEY is configured and sanitizes greeting names', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM_EMAIL = 'QuestEdge <noreply@questedge.in>';
    process.env.SENDGRID_API_KEY = 'SG.expired';
    process.env.SENDGRID_FROM_EMAIL = 'old@questedge.in';
    mockResendSend.mockResolvedValue({ data: { id: 'email_123' }, error: null });

    const service = new EmailService();
    await service.sendApplicationConfirmation({
      toEmail: 'candidate@example.com',
      candidateName: 'Visit evil.com\nClick here',
      companyName: 'Ignova',
      mandateTitle: 'Human Resources',
    });

    expect(mockResendSend).toHaveBeenCalledTimes(1);
    expect(mockSgSend).not.toHaveBeenCalled();
    const sent = mockResendSend.mock.calls[0][0];
    expect(sent.from).toBe('QuestEdge <noreply@questedge.in>');
    expect(sent.to).toEqual(['candidate@example.com']);
    expect(sent.text).toContain('Hi there,');
    expect(sent.text).not.toContain('evil.com');
    expect(sent.html).toContain(encodeURIComponent('/candidate/applications'));
  });

  it('wraps bare RESEND_FROM_EMAIL cleanly and swallows Resend API errors', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM_EMAIL = 'noreply@questedge.in';
    mockResendSend.mockResolvedValue({
      data: null,
      error: { message: 'domain not verified' },
    });

    const service = new EmailService();
    await expect(
      service.sendConsentRequest({
        toEmail: 'cand@example.com',
        candidateName: 'Priya',
        recruiterName: 'Amit',
        companyName: 'Ignova',
        mandateTitle: 'AI Engineer',
        consentToken: 'tok_secret_12345',
      }),
    ).resolves.toBeUndefined();

    expect(mockResendSend.mock.calls[0][0].from).toBe(
      '"QuestEdge Referral" <noreply@questedge.in>',
    );
  });

  it('falls back to SendGrid when RESEND_API_KEY is unset', async () => {
    process.env.SENDGRID_API_KEY = 'SG.valid';
    process.env.SENDGRID_FROM_EMAIL = 'noreply@questedge.in';
    mockSgSend.mockResolvedValue([{ statusCode: 202 }]);

    const service = new EmailService();
    await service.sendReferralStatusUpdate({
      toEmail: 'scout@example.com',
      recruiterName: 'Amit',
      candidateName: 'Priya',
      mandateTitle: 'AI Engineer',
      newStatus: 'SHORTLISTED',
    });

    expect(mockResendSend).not.toHaveBeenCalled();
    expect(mockSgSend).toHaveBeenCalledTimes(1);
    expect(mockSgSend.mock.calls[0][0].from).toBe(
      '"QuestEdge Updates" <noreply@questedge.in>',
    );
  });

  it('sends referral withdrawn notice and skips placeholder/internal recipients', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM_EMAIL = 'QuestEdge <noreply@questedge.in>';
    mockResendSend.mockResolvedValue({ data: { id: 'email_456' }, error: null });

    const service = new EmailService();
    await service.sendReferralWithdrawn({
      toEmail: 'candidate@example.com',
      candidateName: 'Priya',
      recruiterName: 'Amit',
      companyName: 'Ignova',
      mandateTitle: 'AI Engineer',
    });
    await service.sendReferralWithdrawn({
      toEmail: 'dummy@placeholder.com',
      candidateName: 'Dummy',
      recruiterName: 'Amit',
      companyName: 'Ignova',
      mandateTitle: 'AI Engineer',
    });
    await service.sendReferralWithdrawn({
      toEmail: 'system@questedge.internal',
      candidateName: 'Sys',
      recruiterName: 'Amit',
      companyName: 'Ignova',
      mandateTitle: 'AI Engineer',
    });

    expect(mockResendSend).toHaveBeenCalledTimes(1);
    const sent = mockResendSend.mock.calls[0][0];
    expect(sent.subject).toBe('Referral withdrawn: AI Engineer at Ignova');
    expect(sent.html).toContain('no longer active');
  });
});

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
      companyName: 'Example Corp',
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
        companyName: 'Example Corp',
        mandateTitle: 'AI Engineer',
        consentToken: 'tok_secret_12345',
      }),
    ).resolves.toBe(false);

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
      companyName: 'Example Corp',
      mandateTitle: 'AI Engineer',
    });
    await service.sendReferralWithdrawn({
      toEmail: 'dummy@placeholder.com',
      candidateName: 'Dummy',
      recruiterName: 'Amit',
      companyName: 'Example Corp',
      mandateTitle: 'AI Engineer',
    });
    await service.sendReferralWithdrawn({
      toEmail: 'system@questedge.internal',
      candidateName: 'Sys',
      recruiterName: 'Amit',
      companyName: 'Example Corp',
      mandateTitle: 'AI Engineer',
    });

    expect(mockResendSend).toHaveBeenCalledTimes(1);
    const sent = mockResendSend.mock.calls[0][0];
    expect(sent.subject).toBe('Referral withdrawn: AI Engineer at Example Corp');
    expect(sent.html).toContain('no longer active');
  });

  it('fails over to Brevo on Resend quota exceeded and cools down Resend on subsequent sends', async () => {
    const origFetch = global.fetch;
    try {
      process.env.RESEND_API_KEY = 're_test_key';
      process.env.RESEND_FROM_EMAIL = 'QuestEdge <noreply@questedge.in>';
      process.env.BREVO_API_KEY = 'xkeysib_test';
      mockResendSend.mockResolvedValue({
        data: null,
        error: {
          statusCode: 429,
          name: 'daily_quota_exceeded',
          message: 'You have reached your daily email sending quota.',
        },
      });
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 201,
        text: jest.fn().mockResolvedValue(JSON.stringify({ messageId: '<brevo-1>' })),
      });
      global.fetch = fetchMock as any;

      const service = new EmailService();
      await service.sendApplicationConfirmation({
        toEmail: 'first@example.com',
        candidateName: 'Priya',
        companyName: 'Example Corp',
        mandateTitle: 'AI Engineer',
      });
      await service.sendApplicationConfirmation({
        toEmail: 'second@example.com',
        candidateName: 'Arjun',
        companyName: 'Example Corp',
        mandateTitle: 'AI Engineer',
      });

      expect(mockResendSend).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const firstBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(firstBody.to).toEqual([{ email: 'first@example.com' }]);
      expect(firstBody.sender.email).toBe('noreply@questedge.in');
    } finally {
      global.fetch = origFetch;
      delete process.env.BREVO_API_KEY;
    }
  });

  it('does NOT fail over to Brevo on Resend 422 validation error', async () => {
    const origFetch = global.fetch;
    try {
      process.env.RESEND_API_KEY = 're_test_key';
      process.env.BREVO_API_KEY = 'xkeysib_test';
      mockResendSend.mockResolvedValue({
        data: null,
        error: {
          statusCode: 422,
          name: 'validation_error',
          message: 'Invalid `to` field',
        },
      });
      const fetchMock = jest.fn();
      global.fetch = fetchMock as any;

      const service = new EmailService();
      await service.sendApplicationConfirmation({
        toEmail: 'bad-recipient@example.com',
        candidateName: 'Test',
        companyName: 'Example Corp',
        mandateTitle: 'AI Engineer',
      });

      expect(mockResendSend).toHaveBeenCalledTimes(1);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      global.fetch = origFetch;
      delete process.env.BREVO_API_KEY;
    }
  });
});

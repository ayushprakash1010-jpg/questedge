import sgMail = require('@sendgrid/mail');
import { EmailService } from './email.service';

describe('EmailService SendGrid fallback', () => {
  const prevResend = process.env.RESEND_API_KEY;
  const prevSendGrid = process.env.SENDGRID_API_KEY;
  const prevSendGridFrom = process.env.SENDGRID_FROM_EMAIL;

  afterEach(() => {
    jest.restoreAllMocks();
    if (prevResend === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevResend;
    if (prevSendGrid === undefined) delete process.env.SENDGRID_API_KEY;
    else process.env.SENDGRID_API_KEY = prevSendGrid;
    if (prevSendGridFrom === undefined) delete process.env.SENDGRID_FROM_EMAIL;
    else process.env.SENDGRID_FROM_EMAIL = prevSendGridFrom;
  });

  it('initializes SendGrid cleanly without TypeError when SENDGRID_API_KEY is set', async () => {
    delete process.env.RESEND_API_KEY;
    process.env.SENDGRID_API_KEY = 'SG.test_dummy_key';
    process.env.SENDGRID_FROM_EMAIL = 'QuestEdge <noreply@questedge.in>';

    const setKeySpy = jest.spyOn(sgMail, 'setApiKey').mockImplementation(() => undefined as any);
    const sendSpy = jest.spyOn(sgMail, 'send').mockResolvedValue([{ statusCode: 202 } as any, {}]);

    const svc = new EmailService();
    await svc.sendEmail('candidate@example.com', 'OTP Verification', '<p>123456</p>');

    expect(setKeySpy).toHaveBeenCalledWith('SG.test_dummy_key');
    expect(sendSpy).toHaveBeenCalledWith({
      to: 'candidate@example.com',
      from: 'QuestEdge <noreply@questedge.in>',
      subject: 'OTP Verification',
      html: '<p>123456</p>',
    });
  });

  it('skips non-deliverable placeholder and internal addresses', async () => {
    delete process.env.RESEND_API_KEY;
    process.env.SENDGRID_API_KEY = 'SG.test_dummy_key';
    process.env.SENDGRID_FROM_EMAIL = 'QuestEdge <noreply@questedge.in>';

    const sendSpy = jest.spyOn(sgMail, 'send').mockResolvedValue([{ statusCode: 202 } as any, {}]);
    const svc = new EmailService();

    await svc.sendEmail('user-1@placeholder.com', 'Test', '<p>hi</p>');
    await svc.sendEmail('hiring-12345678@questedge.internal', 'Test', '<p>hi</p>');

    expect(sendSpy).not.toHaveBeenCalled();
  });

  it('defaults relative actionUrl to https://questedge.in in production when FRONTEND_URL is unset', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevFrontend = process.env.FRONTEND_URL;
    try {
      delete process.env.RESEND_API_KEY;
      delete process.env.FRONTEND_URL;
      process.env.NODE_ENV = 'production';
      process.env.SENDGRID_API_KEY = 'SG.test_dummy_key';
      process.env.SENDGRID_FROM_EMAIL = 'QuestEdge <noreply@questedge.in>';

      jest.spyOn(sgMail, 'setApiKey').mockImplementation(() => undefined as any);
      const sendSpy = jest.spyOn(sgMail, 'send').mockResolvedValue([{ statusCode: 202 } as any, {}]);

      const svc = new EmailService();
      await svc.sendNotificationEmail(
        'candidate@example.com',
        'BGV Consent',
        'Please complete consent.',
        '/bgv/consent/tok_123',
      );

      expect(sendSpy).toHaveBeenCalledTimes(1);
      const payload = sendSpy.mock.calls[0][0] as any;
      expect(payload.html).toContain('href="https://questedge.in/bgv/consent/tok_123"');
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevFrontend === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = prevFrontend;
    }
  });

  it('sends via Brevo directly when RESEND_API_KEY is unset and preserves replyTo', async () => {
    const origFetch = global.fetch;
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevBrevoFrom = process.env.BREVO_FROM_EMAIL;
    try {
      delete process.env.RESEND_API_KEY;
      process.env.BREVO_API_KEY = 'xkeysib_test';
      process.env.BREVO_FROM_EMAIL = 'QuestEdge <noreply@questedge.in>';

      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 201,
        text: jest.fn().mockResolvedValue(JSON.stringify({ messageId: '<brevo-2>' })),
      });
      global.fetch = fetchMock as any;

      const svc = new EmailService();
      await svc.sendEmail(
        'team@example.com',
        'Contact inquiry',
        '<p>Hi team</p>',
        { replyTo: 'visitor@example.com' },
      );

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body.replyTo).toEqual({ email: 'visitor@example.com' });
      expect(body.to).toEqual([{ email: 'team@example.com' }]);
    } finally {
      global.fetch = origFetch;
      if (prevBrevo === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = prevBrevo;
      if (prevBrevoFrom === undefined) delete process.env.BREVO_FROM_EMAIL;
      else process.env.BREVO_FROM_EMAIL = prevBrevoFrom;
    }
  });
});

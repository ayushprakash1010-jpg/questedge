import { Test, TestingModule } from '@nestjs/testing';
import { PublicContactService } from './public-contact.service';
import { TicketsService } from './tickets.service';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../email/email.service';

describe('PublicContactService', () => {
  let service: PublicContactService;
  const prisma = {
    organization: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
  };
  const ticketsService = {
    createTicket: jest.fn(),
  };
  const emailService = {
    sendEmail: jest.fn(),
  };

  const prevInbox = process.env.CONTACT_INBOX_EMAIL;
  const prevAdmins = process.env.SUPPORT_ADMIN_EMAILS;

  beforeEach(async () => {
    jest.clearAllMocks();
    delete process.env.CONTACT_INBOX_EMAIL;
    delete process.env.SUPPORT_ADMIN_EMAILS;

    prisma.organization.findFirst.mockResolvedValue({ id: 'org-platform-1' });
    ticketsService.createTicket.mockResolvedValue({
      id: 'abcd1234-5678-90ef-ghij-klmnopqrstuv',
    });
    emailService.sendEmail.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PublicContactService,
        { provide: PrismaService, useValue: prisma },
        { provide: TicketsService, useValue: ticketsService },
        { provide: EmailService, useValue: emailService },
      ],
    }).compile();

    service = module.get(PublicContactService);
  });

  afterEach(() => {
    if (prevInbox === undefined) delete process.env.CONTACT_INBOX_EMAIL;
    else process.env.CONTACT_INBOX_EMAIL = prevInbox;
    if (prevAdmins === undefined) delete process.env.SUPPORT_ADMIN_EMAILS;
    else process.env.SUPPORT_ADMIN_EMAILS = prevAdmins;
  });

  it('silently ignores submissions with a filled honeypot field', async () => {
    const res = await service.submitContact({
      reason: 'company-setup',
      firstName: 'Bot',
      lastName: 'User',
      email: 'bot@example.com',
      message: 'Spam message that is long enough',
      website: 'https://spam.example',
    });

    expect(res).toEqual({ ok: true, received: true });
    expect(ticketsService.createTicket).not.toHaveBeenCalled();
    expect(emailService.sendEmail).not.toHaveBeenCalled();
  });

  it('saves ticket, escapes HTML, strips header newlines, and notifies CONTACT_INBOX_EMAIL with replyTo', async () => {
    process.env.CONTACT_INBOX_EMAIL = 'team@questedge.in';

    const res = await service.submitContact({
      reason: 'billing',
      firstName: 'Asha\r\nBcc:evil@x.com',
      lastName: '<script>x</script>',
      email: 'asha@example.com',
      message: 'Need help with invoice <img src=x onerror=alert(1)>',
    });

    expect(res).toEqual({ ok: true, referenceId: 'ABCD1234' });
    expect(ticketsService.createTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: 'org-platform-1',
        category: 'BILLING',
        priority: 'HIGH',
        reportedBy: 'asha@example.com',
        tags: ['public-contact', 'billing'],
      }),
      '',
    );

    expect(emailService.sendEmail).toHaveBeenCalledTimes(1);
    const [to, subject, html, options] = emailService.sendEmail.mock.calls[0];
    expect(to).toBe('team@questedge.in');
    expect(subject).not.toMatch(/[\r\n]/);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('companies@questedge.in');
    expect(options).toEqual({ replyTo: 'asha@example.com' });
  });

  it('falls back to SUPPORT_ADMIN_EMAILS and deduplicates valid addresses', async () => {
    process.env.SUPPORT_ADMIN_EMAILS =
      'ops@questedge.in, invalid-entry, OPS@questedge.in, founder@questedge.in';

    const res = await service.submitContact({
      reason: 'candidate-help',
      firstName: 'Riya',
      lastName: 'Sen',
      email: 'riya@example.com',
      message: 'I have a question about my referral consent link.',
    });

    expect(res).toEqual({ ok: true, referenceId: 'ABCD1234' });
    expect(emailService.sendEmail).toHaveBeenCalledTimes(2);
    expect(emailService.sendEmail).toHaveBeenNthCalledWith(
      1,
      'ops@questedge.in',
      expect.any(String),
      expect.stringContaining('candidates@questedge.in'),
      { replyTo: 'riya@example.com' },
    );
  });

  it('still succeeds cleanly when no inbox env var is configured or email throws', async () => {
    const res1 = await service.submitContact({
      reason: 'support',
      firstName: 'Dev',
      lastName: 'Mehta',
      email: 'dev@example.com',
      message: 'My dashboard is showing an unexpected error message.',
    });
    expect(res1).toEqual({ ok: true, referenceId: 'ABCD1234' });
    expect(emailService.sendEmail).not.toHaveBeenCalled();

    process.env.CONTACT_INBOX_EMAIL = 'team@questedge.in';
    emailService.sendEmail.mockRejectedValueOnce(new Error('Resend timeout'));

    const res2 = await service.submitContact({
      reason: 'recruiter-join',
      firstName: 'Dev',
      lastName: 'Mehta',
      email: 'dev@example.com',
      message: 'Looking forward to joining as a talent scout.',
    });
    expect(res2).toEqual({ ok: true, referenceId: 'ABCD1234' });
  });
});

import { BadRequestException } from '@nestjs/common';
import {
  BgvCheckStatus,
  BgvCheckType,
  BgvFinding,
  BgvProfileStatus,
  BgvVendor,
} from '@prisma/client';
import { createEnginePrisma } from '../../../test/mocks/prisma-engine';
import { matchesWhere } from '../../../test/mocks/prisma-rows';
import { BGV_CONSENT_NOTICE_VERSION, BgvService } from './bgv.service';

describe('BgvService OTP delivery & override finalization', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevResend = process.env.RESEND_API_KEY;
  const prevSendGrid = process.env.SENDGRID_API_KEY;

  afterEach(() => {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevResend === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevResend;
    if (prevSendGrid === undefined) delete process.env.SENDGRID_API_KEY;
    else process.env.SENDGRID_API_KEY = prevSendGrid;
    jest.clearAllMocks();
  });

  function buildService(overrides?: { withEmail?: boolean }) {
    const prisma: any = {
      bgvProfile: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          offer: null,
          candidate: { name: 'Asha', email: 'asha@example.com', applications: [] },
        }),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      bgvCheck: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      candidateJoining: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
    };
    const email = { sendEmail: jest.fn().mockResolvedValue(undefined) };
    const ai = { summarise: jest.fn().mockResolvedValue({ overall_recommendation: 'CLEAR' }) };
    const svc = new BgvService(
      prisma,
      {} as any,
      {} as any,
      ai as any,
      overrides?.withEmail === false ? undefined : (email as any),
    );
    return { svc, prisma, email };
  }

  it('sends BGV consent OTP via Email when RESEND_API_KEY is configured', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    const { svc, prisma, email } = buildService();
    prisma.bgvProfile.findUnique.mockResolvedValue({
      id: 'prof-1',
      status: BgvProfileStatus.CONSENT_PENDING,
      candidate: { id: 'c-1', name: 'Asha', email: 'asha@example.com', phone: null },
      organization: { id: 'org-1', name: 'Acme' },
      checks: [{ type: BgvCheckType.PAN }],
    });

    const res = await svc.startConsent('tok-1', '127.0.0.1');

    expect(res.sent).toBe(true);
    expect(res.channel).toBe('email');
    expect(email.sendEmail).toHaveBeenCalledWith(
      'asha@example.com',
      expect.stringContaining('OTP'),
      expect.stringContaining('Hi Asha'),
    );
  });

  it('sends BGV consent OTP via Email when SENDGRID_API_KEY is configured', async () => {
    delete process.env.RESEND_API_KEY;
    process.env.SENDGRID_API_KEY = 'SG.test_key';
    const { svc, prisma, email } = buildService();
    prisma.bgvProfile.findUnique.mockResolvedValue({
      id: 'prof-1',
      status: BgvProfileStatus.CONSENT_PENDING,
      candidate: { id: 'c-1', name: 'Asha', email: 'asha@example.com', phone: null },
      organization: { id: 'org-1', name: 'Acme' },
      checks: [{ type: BgvCheckType.PAN }],
    });

    const res = await svc.startConsent('tok-1', '127.0.0.1');

    expect(res.sent).toBe(true);
    expect(res.channel).toBe('email');
    expect(email.sendEmail).toHaveBeenCalledWith(
      'asha@example.com',
      expect.stringContaining('OTP'),
      expect.stringContaining('Hi Asha'),
    );
  });

  it('fails closed in production when RESEND_API_KEY and SENDGRID_API_KEY are missing', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.RESEND_API_KEY;
    delete process.env.SENDGRID_API_KEY;
    const { svc, prisma } = buildService();
    prisma.bgvProfile.findUnique.mockResolvedValue({
      id: 'prof-1',
      status: BgvProfileStatus.CONSENT_PENDING,
      candidate: { id: 'c-1', name: 'Asha', email: 'asha@example.com', phone: null },
      organization: { id: 'org-1', name: 'Acme' },
      checks: [{ type: BgvCheckType.PAN }],
    });

    await expect(svc.startConsent('tok-1', '127.0.0.1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('recomputes profile status from NEEDS_REVIEW to COMPLETED when HR overrides finding to CLEAR', async () => {
    const { svc, prisma } = buildService();
    prisma.bgvCheck.findFirst.mockResolvedValue({
      id: 'chk-1',
      profileId: 'prof-1',
      finding: BgvFinding.DISCREPANCY,
      response: {},
    });
    prisma.bgvCheck.update.mockResolvedValue({});
    prisma.bgvCheck.findUnique.mockResolvedValue({
      id: 'chk-1',
      finding: BgvFinding.CLEAR,
    });
    prisma.bgvProfile.findUnique.mockResolvedValue({
      id: 'prof-1',
      orgId: 'org-1',
      status: BgvProfileStatus.NEEDS_REVIEW,
      vendor: BgvVendor.AUTHBRIDGE,
      offerId: null,
      candidate: { name: 'Asha' },
      checks: [
        {
          id: 'chk-1',
          type: BgvCheckType.PAN,
          status: BgvCheckStatus.COMPLETED,
          finding: BgvFinding.CLEAR,
          reportUrl: null,
          response: {},
        },
      ],
    });

    await svc.overrideFinding(
      'org-1',
      'chk-1',
      'hr-1',
      BgvFinding.CLEAR,
      'Verified original document',
    );

    expect(prisma.bgvProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'prof-1' },
        data: expect.objectContaining({
          status: BgvProfileStatus.COMPLETED,
        }),
      }),
    );
  });

  it('transitions a QUEUED check to COMPLETED on override so manual BGV can finalize', async () => {
    const { svc, prisma } = buildService();
    prisma.bgvCheck.findFirst.mockResolvedValue({
      id: 'chk-q1',
      profileId: 'prof-q1',
      status: BgvCheckStatus.QUEUED,
      finding: BgvFinding.PENDING,
      completedAt: null,
      response: {},
    });
    prisma.bgvCheck.update.mockResolvedValue({});
    prisma.bgvCheck.findUnique.mockResolvedValue({
      id: 'chk-q1',
      status: BgvCheckStatus.COMPLETED,
      finding: BgvFinding.CLEAR,
    });
    prisma.bgvProfile.findUnique.mockResolvedValue({
      id: 'prof-q1',
      orgId: 'org-1',
      status: BgvProfileStatus.IN_PROGRESS,
      vendor: BgvVendor.AUTHBRIDGE,
      offerId: 'offer-1',
      candidate: { name: 'Asha' },
      checks: [
        {
          id: 'chk-q1',
          type: BgvCheckType.PAN,
          status: BgvCheckStatus.COMPLETED,
          finding: BgvFinding.CLEAR,
          reportUrl: null,
          response: {},
        },
      ],
    });
    prisma.candidateJoining.findUnique.mockResolvedValue({
      id: 'join-1',
      offerId: 'offer-1',
      status: 'IN_PROGRESS',
    });

    await svc.overrideFinding(
      'org-1',
      'chk-q1',
      'hr-1',
      BgvFinding.CLEAR,
      'Manually verified PAN card document',
    );

    expect(prisma.bgvCheck.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'chk-q1' },
        data: expect.objectContaining({
          finding: BgvFinding.CLEAR,
          status: BgvCheckStatus.COMPLETED,
          failureReason: null,
        }),
      }),
    );
    expect(prisma.bgvProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'prof-q1' },
        data: expect.objectContaining({
          status: BgvProfileStatus.COMPLETED,
          riskScore: 'GREEN',
        }),
      }),
    );
    expect(prisma.candidateJoining.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'join-1' },
        data: { status: 'READY_TO_JOIN' },
      }),
    );
  });

  it('regenerates AI summary for completed BGV profiles and resolves override actor names', async () => {
    const { svc, prisma } = buildService();
    const ai = (svc as any).ai;
    ai.summarise.mockResolvedValue({
      overall_recommendation: 'PROCEED',
      key_findings: ['All 2 verification checks completed cleanly.'],
      discrepancies: [],
      executive_summary: 'Verified identity and employment with zero discrepancies.',
    });
    prisma.user = {
      findMany: jest.fn().mockResolvedValue([
        { id: 'hr-1', name: 'Ayush Prakash', email: 'ayush@neontech.in' },
      ]),
    };
    const profileRow = {
      id: 'prof-regen-1',
      orgId: 'org-1',
      status: BgvProfileStatus.COMPLETED,
      vendor: BgvVendor.AUTHBRIDGE,
      candidate: { id: 'c-1', name: 'Kavita Patel', email: 'kavita@example.com' },
      offer: { id: 'offer-1', status: 'ACCEPTED' },
      checks: [
        {
          id: 'chk-1',
          type: BgvCheckType.PAN,
          status: BgvCheckStatus.COMPLETED,
          finding: BgvFinding.CLEAR,
          reportUrl: null,
          response: {
            overrides: [
              {
                userId: 'hr-1',
                from: 'PENDING',
                to: 'CLEAR',
                justification: 'Verified uploaded PAN document',
                at: '2026-11-30T12:30:00.000Z',
              },
            ],
          },
        },
      ],
    };
    prisma.bgvProfile.findFirst.mockResolvedValue(profileRow);
    prisma.bgvProfile.update.mockResolvedValue({
      ...profileRow,
      aiSummary: { overall_recommendation: 'PROCEED' },
    });

    const result = await svc.regenerateAiSummary('org-1', 'prof-regen-1');

    expect(ai.summarise).toHaveBeenCalledTimes(1);
    expect(prisma.bgvProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'prof-regen-1' },
        data: expect.objectContaining({
          riskScore: 'GREEN',
          aiSummary: expect.objectContaining({
            executive_summary: 'Verified identity and employment with zero discrepancies.',
          }),
        }),
      }),
    );
    expect((result.checks[0] as any).response.overrides[0].actorName).toBe(
      'Ayush Prakash',
    );
  });

  it('rejects AI summary regeneration when profile has unfinished checks or is cancelled', async () => {
    const { svc, prisma } = buildService();
    prisma.bgvProfile.findFirst.mockResolvedValueOnce({
      id: 'prof-open-1',
      orgId: 'org-1',
      status: BgvProfileStatus.IN_PROGRESS,
      vendor: BgvVendor.AUTHBRIDGE,
      candidate: { name: 'Kavita', email: 'k@example.com' },
      checks: [
        { id: 'chk-1', type: BgvCheckType.PAN, status: BgvCheckStatus.IN_PROGRESS, finding: BgvFinding.PENDING },
      ],
    });
    await expect(svc.regenerateAiSummary('org-1', 'prof-open-1')).rejects.toThrow(
      /Wait for all verification checks/i,
    );

    prisma.bgvProfile.findFirst.mockResolvedValueOnce({
      id: 'prof-cancel-1',
      orgId: 'org-1',
      status: BgvProfileStatus.CANCELLED,
      vendor: BgvVendor.AUTHBRIDGE,
      candidate: { name: 'Kavita', email: 'k@example.com' },
      checks: [],
    });
    await expect(svc.regenerateAiSummary('org-1', 'prof-cancel-1')).rejects.toThrow(
      /cancelled/i,
    );
  });
});

describe('BGV consent', () => {
  const MINUTE = 60_000;
  const START = new Date('2026-12-31T10:00:00Z');
  let row: any;
  let contact: any;
  let email: { sendEmail: jest.Mock; sendNotificationEmail: jest.Mock };
  let queue: { enqueue: jest.Mock };
  let service: BgvService;
  const env = { ...process.env };

  beforeEach(() => {
    jest.useFakeTimers({ now: START });
    process.env.RESEND_API_KEY = 're_test_key';
    contact = {
      offer: null,
      candidate: { name: 'Asha Rao', email: 'asha@example.com', applications: [] },
    };
    row = {
      id: 'bgv-1',
      orgId: 'org-1',
      status: BgvProfileStatus.CONSENT_PENDING,
      consentToken: 'private-token',
      consentOtp: null,
      consentOtpExp: null,
      consentOtpSentAt: null,
      consentOtpAttempts: 0,
      retentionDays: 90,
      vendor: 'MANUAL',
      vendorRefId: 'vendor-secret',
      summaryJson: { raw: 'pii' },
      organization: { id: 'org-1', name: 'Acme' },
      checks: [{ type: BgvCheckType.PAN }],
    };
    const save = (data: any) => {
      for (const [key, value] of Object.entries<any>(data)) {
        row[key] = value?.increment ? row[key] + value.increment : value;
      }
    };
    const read = jest.fn(async ({ where }: any) =>
      matchesWhere(row, where)
        ? { ...row, ...contact, candidate: { id: 'c-1', phone: '+919876543210', ...contact.candidate } }
        : null,
    );
    const prisma: any = {
      bgvProfile: {
        findUnique: read,
        findFirst: read,
        findUniqueOrThrow: read,
        update: jest.fn(async ({ data }: any) => save(data)),
        updateMany: jest.fn(async ({ where, data }: any) => {
          if (!matchesWhere(row, where)) return { count: 0 };
          save(data);
          return { count: 1 };
        }),
      },
    };
    email = {
      sendEmail: jest.fn().mockResolvedValue(true),
      sendNotificationEmail: jest.fn().mockResolvedValue(true),
    };
    queue = { enqueue: jest.fn().mockResolvedValue(undefined) };
    service = new BgvService(prisma, {} as any, queue as any, {} as any, email as any);
  });
  afterEach(() => {
    jest.useRealTimers();
    process.env = { ...env };
  });

  const start = () => service.startConsent('private-token', '203.0.113.7');
  const code = () => />(\d{6})</.exec(email.sendEmail.mock.calls.at(-1)[2])![1];
  const wrong = () => (code() === '111111' ? '222222' : '111111');
  const sign = (otp: string, name = ' Asha Rao ') =>
    service.verifyConsent('private-token', otp, name, '203.0.113.7', 'Firefox');

  it('keeps proof of who agreed, to which notice, when and from where', async () => {
    await start();
    expect(row.consentOtp).toHaveLength(64);
    expect(JSON.stringify(row)).not.toContain(code());

    await sign(code());

    expect(row).toMatchObject({
      status: BgvProfileStatus.IN_PROGRESS,
      consentedAt: START,
      consentSignedName: 'Asha Rao',
      consentNoticeVersion: BGV_CONSENT_NOTICE_VERSION,
      consentIp: '203.0.113.7',
      consentUserAgent: 'Firefox',
      consentOtp: null,
    });
    expect(queue.enqueue).toHaveBeenCalledTimes(1);
  });

  it('records one consent and starts the checks once when the button is clicked twice', async () => {
    await start();
    const clicks = await Promise.allSettled([sign(code()), sign(code())]);

    expect(clicks.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(queue.enqueue).toHaveBeenCalledTimes(1);
  });

  it('needs a typed name', async () => {
    await start();
    await expect(sign(code(), '  ')).rejects.toThrow('type your full name');
    expect(row.status).toBe(BgvProfileStatus.CONSENT_PENDING);
  });

  it('locks after ten wrong codes, even when they arrive together or a new code is asked for', async () => {
    await start();
    const guesses = await Promise.allSettled(Array.from({ length: 6 }, () => sign(wrong())));
    expect(guesses.every(({ status }) => status === 'rejected')).toBe(true);
    expect(row.consentOtpAttempts).toBe(6);

    // The count is saved, so neither a new code nor a server restart resets it
    jest.advanceTimersByTime(MINUTE);
    await start();
    await Promise.allSettled(Array.from({ length: 6 }, () => sign(wrong())));

    expect(row.consentOtpAttempts).toBe(10);
    await expect(sign(code())).rejects.toThrow('Too many failed attempts');
    jest.advanceTimersByTime(MINUTE);
    await expect(start()).rejects.toThrow('Too many failed attempts');
    expect(row.status).toBe(BgvProfileStatus.CONSENT_PENDING);
  });

  it('refuses an expired code, and lets HR lift a lockout by sending the link again', async () => {
    await start();
    jest.advanceTimersByTime(10 * MINUTE + 1);
    await expect(sign(code())).rejects.toThrow('expired');

    row.consentOtpAttempts = 10;
    await expect(service.sendLink('org-1', 'bgv-1')).resolves.toEqual({ sentTo: 'as***@example.com' });
    await start();
    await sign(code());
    expect(row.status).toBe(BgvProfileStatus.IN_PROGRESS);
  });

  it('emails one code when it is asked for twice, and another after 30 seconds', async () => {
    const clicks = await Promise.allSettled([start(), start()]);
    expect(clicks.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(31_000);
    await start();
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
  });

  it("sends the link and codes to the candidate's own account, not the address company staff can edit", async () => {
    contact.candidate = {
      name: 'Asha Rao',
      email: 'edited-by-staff@example.com',
      applications: [{ candidateProfile: { email: 'asha.account@example.com' } }],
    };
    await service.sendLink('org-1', 'bgv-1');
    await start();

    expect(email.sendNotificationEmail.mock.calls[0][0]).toBe('asha.account@example.com');
    expect(email.sendNotificationEmail.mock.calls[0][3]).toBe('/bgv/consent/private-token');
    expect(email.sendEmail.mock.calls[0][0]).toBe('asha.account@example.com');
  });

  it('sends no link for another company, an answered request or when the email fails', async () => {
    await expect(service.sendLink('org-2', 'bgv-1')).rejects.toThrow('not found');

    email.sendNotificationEmail.mockResolvedValueOnce(false);
    row.consentOtpAttempts = 10;
    await expect(service.sendLink('org-1', 'bgv-1')).rejects.toThrow("couldn't email");
    expect(row.consentOtpAttempts).toBe(10);

    row.status = BgvProfileStatus.IN_PROGRESS;
    await expect(service.sendLink('org-1', 'bgv-1')).rejects.toThrow('already answered');
  });

  it('never gives company staff the link or the code', async () => {
    jest.useRealTimers();
    // The real Prisma client, with an engine that returns every column a query selects
    const candidate = { id: 'c-1', name: 'Asha Rao', email: 'asha@example.com', applications: [] };
    const profile = Object.defineProperties(
      { ...row, consentOtp: 'code-hash', organization: undefined, checks: undefined },
      { candidate: { value: candidate }, checks: { value: [] }, offer: { value: null } },
    );
    const prisma = createEnginePrisma({ BgvProfile: profile, Candidate: candidate });
    const staff = new BgvService(prisma, {} as any, queue as any, {} as any, email as any);

    const responses = {
      list: await staff.listForOrg('org-1'),
      detail: await staff.findOneForOrg('org-1', 'bgv-1'),
      send: await staff.sendLink('org-1', 'bgv-1'),
      cancel: await staff.cancelProfile('org-1', 'bgv-1', 'No longer needed'),
      create: await prisma.bgvProfile.create({ data: row, include: { candidate: true } }),
    };

    expect(email.sendNotificationEmail.mock.calls[0][3]).toBe('/bgv/consent/private-token');
    expect(responses.detail).toMatchObject({ id: 'bgv-1', candidate: { name: 'Asha Rao' } });
    expect(responses.send).toEqual({ sentTo: 'as***@example.com' });
    expect(JSON.stringify(responses)).not.toMatch(/private-token|code-hash/);
  });

  it('shows the person opening the link only what the consent page needs', async () => {
    const page: any = await service.findByConsentToken('private-token');

    expect(Object.keys(page).sort()).toEqual(
      ['candidate', 'checks', 'id', 'organization', 'retentionDays', 'status', 'vendor'].sort(),
    );
    expect(page.candidate).toEqual({ name: 'Asha Rao', email: 'as***@example.com' });
  });
});

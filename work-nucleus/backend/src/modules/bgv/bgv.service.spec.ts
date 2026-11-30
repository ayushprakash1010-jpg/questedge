import { BadRequestException } from '@nestjs/common';
import {
  BgvCheckStatus,
  BgvCheckType,
  BgvFinding,
  BgvProfileStatus,
  BgvVendor,
} from '@prisma/client';
import { BgvService } from './bgv.service';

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
        update: jest.fn(),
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

  it('stores SHA-256 hashed consent OTP and invalidates after 5 failed verification attempts', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    const { svc, prisma, email } = buildService();
    const profileBase = {
      id: 'prof-otp-1',
      status: BgvProfileStatus.CONSENT_PENDING,
      candidate: { id: 'c-1', name: 'Asha', email: 'asha@example.com', phone: null },
      organization: { id: 'org-1', name: 'Acme' },
      checks: [{ type: BgvCheckType.PAN }],
    };
    prisma.bgvProfile.findUnique.mockResolvedValue(profileBase);
    let storedHash: string | null = null;
    let storedExp: Date | null = null;
    prisma.bgvProfile.update.mockImplementation(({ data }: any) => {
      if (data.consentOtp !== undefined) storedHash = data.consentOtp;
      if (data.consentOtpExp !== undefined) storedExp = data.consentOtpExp;
      return Promise.resolve({ ...profileBase, ...data });
    });

    await svc.startConsent('tok-otp', '127.0.0.1');

    const sentHtml = email.sendEmail.mock.calls[0][2] as string;
    const match = sentHtml.match(/\b(\d{6})\b/);
    expect(match).not.toBeNull();
    const rawOtp = match![1];

    expect(storedHash).toHaveLength(64);
    expect(storedHash).not.toBe(rawOtp);

    prisma.bgvProfile.findUnique.mockImplementation(() =>
      Promise.resolve({
        ...profileBase,
        consentOtp: storedHash,
        consentOtpExp: storedExp,
      }),
    );

    for (let i = 0; i < 4; i++) {
      await expect(
        svc.verifyConsent('tok-otp', '000000', 'Asha', '127.0.0.1'),
      ).rejects.toThrow('Invalid OTP');
      expect(storedHash).toHaveLength(64);
    }

    await expect(
      svc.verifyConsent('tok-otp', '000000', 'Asha', '127.0.0.1'),
    ).rejects.toThrow(/Too many failed OTP attempts/i);
    expect(storedHash).toBeNull();
    expect(storedExp).toBeNull();
  });

  it('minimizes PII returned by findByConsentToken and preserves failed OTP counters across resends with cooldown', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    const { svc, prisma, email } = buildService();
    const profileBase = {
      id: 'prof-hardened-1',
      orgId: 'org-1',
      candidateId: 'c-1',
      status: BgvProfileStatus.CONSENT_PENDING,
      retentionDays: 90,
      vendor: 'MANUAL',
      consentOtp: 'secret-otp-hash',
      consentOtpExp: new Date(),
      consentIpHash: 'secret-ip-hash',
      vendorRefId: 'vendor-secret',
      summaryJson: { raw: 'pii' },
      candidate: {
        id: 'c-1',
        name: 'Asha',
        email: 'asha.sharma@example.com',
        phone: '+919876543210',
      },
      organization: { id: 'org-1', name: 'Acme' },
      checks: [{ type: BgvCheckType.PAN }],
    };

    prisma.bgvProfile.findUnique.mockResolvedValue(profileBase);
    const sanitized = await svc.findByConsentToken('tok-public');
    expect((sanitized as any).consentOtp).toBeUndefined();
    expect((sanitized as any).consentIpHash).toBeUndefined();
    expect((sanitized as any).vendorRefId).toBeUndefined();
    expect((sanitized as any).candidate?.phone).toBeUndefined();
    expect(sanitized.candidate?.email).toBe('as***@example.com');

    let storedHash: string | null = null;
    let storedExp: Date | null = null;
    prisma.bgvProfile.update.mockImplementation(({ data }: any) => {
      if (data.consentOtp !== undefined) storedHash = data.consentOtp;
      if (data.consentOtpExp !== undefined) storedExp = data.consentOtpExp;
      return Promise.resolve({ ...profileBase, ...data });
    });

    let now = Date.now();
    const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      await svc.startConsent('tok-public', '127.0.0.1');
      await expect(
        svc.startConsent('tok-public', '127.0.0.1'),
      ).rejects.toThrow(/Please wait before requesting another OTP/i);

      prisma.bgvProfile.findUnique.mockImplementation(() =>
        Promise.resolve({
          ...profileBase,
          consentOtp: storedHash,
          consentOtpExp: storedExp,
        }),
      );

      for (let i = 0; i < 4; i++) {
        await expect(
          svc.verifyConsent('tok-public', '000000', 'Asha', '127.0.0.1'),
        ).rejects.toThrow('Invalid OTP');
      }
      await expect(
        svc.verifyConsent('tok-public', '000000', 'Asha', '127.0.0.1'),
      ).rejects.toThrow(/Too many failed OTP attempts/i);

      // Even after waiting cooldown and resending OTP, cumulative failure count (5) is NOT wiped
      now += 35_000;
      await svc.startConsent('tok-public', '127.0.0.1');
      expect(email.sendEmail).toHaveBeenCalledTimes(2);

      for (let i = 0; i < 4; i++) {
        await expect(
          svc.verifyConsent('tok-public', '000000', 'Asha', '127.0.0.1'),
        ).rejects.toThrow('Invalid OTP');
      }
      await expect(
        svc.verifyConsent('tok-public', '000000', 'Asha', '127.0.0.1'),
      ).rejects.toThrow(/re-issue/i);

      now += 35_000;
      await expect(
        svc.startConsent('tok-public', '127.0.0.1'),
      ).rejects.toThrow(/re-issue/i);
    } finally {
      nowSpy.mockRestore();
    }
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

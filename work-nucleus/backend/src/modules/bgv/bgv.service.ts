import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  BgvCheckStatus,
  BgvCheckType,
  BgvFinding,
  BgvProfileStatus,
  BgvRiskScore,
  BgvVendor,
  Prisma,
  TicketCategory,
  TicketPriority,
} from '@prisma/client';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { BgvVendorRouter } from '../../integrations/bgv/bgv.service';
import { EmailService } from '../email/email.service';
import { JobQueueService } from '../job-queue/job-queue.service';
import { InitiateBgvDto } from './dto/initiate-bgv.dto';
import {
  detectDiscrepancies,
  findingFromHits,
} from './services/discrepancy-detector';
import { BgvAiService, BgvAiSummary } from './services/bgv-ai.service';
import { CANDIDATE_CONTACT_SELECT, candidateContactEmail } from '../../common/candidate-email';
import {
  BGV_EMPLOYER_SELECT,
  bgvEmployerName,
  OFFER_EMPLOYER_SELECT,
} from '../../common/employer-snapshot';

/** Change this whenever the wording of the consent page changes, so old consents keep their own. */
export const BGV_CONSENT_NOTICE_VERSION = '2026-12-31';

const CODE_TTL_MS = 10 * 60 * 1000;
const CODE_RESEND_MS = 30 * 1000;
/** Tries allowed until HR sends the link again, across every code sent for it. */
const CODE_MAX_ATTEMPTS = 10;
const CODE_LOCKED =
  'Too many failed attempts. Please ask the hiring team to email you a new consent link.';

/** Select these on a profile to find out where the candidate's private link and codes go. */
const BGV_CONTACT_SELECT = {
  offer: { select: { application: { select: CANDIDATE_CONTACT_SELECT } } },
  candidate: {
    select: {
      name: true,
      email: true,
      applications: {
        where: { candidateProfileId: { not: null } },
        select: { candidateProfile: { select: { email: true } } },
        orderBy: { appliedAt: 'desc' },
        take: 1,
      },
    },
  },
} as const satisfies Prisma.BgvProfileSelect;

type BgvContact = Prisma.BgvProfileGetPayload<{ select: typeof BGV_CONTACT_SELECT }>;

/** The candidate's own account comes first, because company staff can't change that address. */
function bgvContactEmail(contact: BgvContact): string | undefined {
  return candidateContactEmail(
    contact.offer?.application ?? {
      candidate: contact.candidate,
      candidateProfile: contact.candidate.applications?.[0]?.candidateProfile,
    },
  );
}

@Injectable()
export class BgvService {
  private readonly logger = new Logger(BgvService.name);
  private maskEmail(email?: string | null): string {
    if (!email || !email.includes('@')) return '***';
    const [local, domain] = email.split('@');
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***@${domain}`;
  }

  /** Tied to the address it was sent to, so a code stops working if that address changes. */
  private hashConsentOtp(profileId: string, email: string, otp: string): string {
    return createHash('sha256')
      .update(`bgv-otp:${profileId}:${email.toLowerCase()}:${otp.trim()}`)
      .digest('hex');
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly router: BgvVendorRouter,
    private readonly queue: JobQueueService,
    private readonly ai: BgvAiService,
    @Optional() private readonly email?: EmailService,
  ) {}

  // ── Profile lifecycle ─────────────────────────────────────────

  async initiate(orgId: string, dto: InitiateBgvDto) {
    const candidate = await this.prisma.candidate.findFirst({
      where: { id: dto.candidateId, orgId },
      include: {
        organization: { select: { name: true } },
        ...BGV_EMPLOYER_SELECT.candidate.select,
      },
    });
    if (!candidate) throw new NotFoundException('Candidate not found');

    const offer = dto.offerId
      ? await this.prisma.offer.findFirst({
          where: { id: dto.offerId, orgId },
          select: OFFER_EMPLOYER_SELECT,
        })
      : null;
    if (dto.offerId && !offer) throw new NotFoundException('Offer not found');

    const existing = await this.prisma.bgvProfile.findFirst({
      where: {
        orgId,
        candidateId: dto.candidateId,
        offerId: dto.offerId ?? null,
        status: { not: BgvProfileStatus.CANCELLED },
      },
    });
    if (existing) {
      throw new BadRequestException(
        `BGV profile already exists for this candidate (id=${existing.id})`,
      );
    }

    const provider = await this.router.getProviderForOrg(orgId);
    const vendorEnum: BgvVendor = providerToEnum(provider.name);

    const consentToken = randomBytes(24).toString('hex');

    const profile = await this.prisma.bgvProfile.create({
      data: {
        orgId,
        candidateId: dto.candidateId,
        offerId: dto.offerId,
        vendor: vendorEnum,
        status: BgvProfileStatus.CONSENT_PENDING,
        consentToken,
        employerDisplayName: bgvEmployerName({
          organization: candidate.organization,
          offer,
          candidate,
        }),
        retentionDays: dto.retentionDays ?? 90,
        checks: {
          create: dto.checkTypes.map((type) => ({
            type,
            status: BgvCheckStatus.QUEUED,
            request: {} as any,
          })),
        },
      },
      include: { checks: true, candidate: true },
    });

    void this.emailConsentLink(orgId, profile.id).catch((err) =>
      this.logger.warn(
        `Could not email the BGV consent link for profile ${profile.id}: ${err?.message || err}`,
      ),
    );

    return profile;
  }

  /**
   * Emails the candidate their private consent link. Staff can't see the link itself: whoever has
   * it can open the consent form as the candidate. Sending it again also lifts a code lockout.
   */
  async sendLink(orgId: string, profileId: string) {
    const sentTo = await this.emailConsentLink(orgId, profileId);
    await this.prisma.bgvProfile.updateMany({
      where: { id: profileId, orgId, status: BgvProfileStatus.CONSENT_PENDING },
      data: { consentOtpAttempts: 0, consentOtp: null, consentOtpExp: null },
    });
    return { sentTo };
  }

  private async emailConsentLink(orgId: string, profileId: string): Promise<string> {
    const profile = await this.prisma.bgvProfile.findFirst({
      where: { id: profileId, orgId },
      select: { status: true, consentToken: true, ...BGV_CONTACT_SELECT },
    });
    if (!profile) throw new NotFoundException('BGV profile not found');
    if (profile.status !== BgvProfileStatus.CONSENT_PENDING) {
      throw new BadRequestException('The candidate has already answered this consent request.');
    }
    const email = bgvContactEmail(profile);
    if (!email) {
      throw new BadRequestException('This candidate has no email address we can send to');
    }
    const sent = await this.email
      ?.sendNotificationEmail(
        email,
        'Action Required: Background Verification Consent',
        `Hi ${profile.candidate.name || 'there'}, please review and authorize your background verification checks using the secure link below. You will verify your consent with a one-time email code. This link is private to you, so please do not forward it.`,
        `/bgv/consent/${encodeURIComponent(profile.consentToken)}`,
      )
      .catch(() => false);
    if (!sent) {
      throw new ServiceUnavailableException(
        "We couldn't email the consent link. Please try again in a few minutes.",
      );
    }
    return this.maskEmail(email);
  }

  async listCandidatesForInitiation(orgId: string) {
    return this.prisma.candidate.findMany({
      where: { orgId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        applications: {
          select: {
            id: true,
            status: true,
            hiringPlan: { select: { id: true, title: true } },
            offer: { select: { id: true, status: true } },
          },
        },
        bgvProfiles: {
          select: { id: true, status: true, offerId: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async listForOrg(orgId: string, opts: { status?: BgvProfileStatus } = {}) {
    return this.prisma.bgvProfile.findMany({
      where: { orgId, ...(opts.status && { status: opts.status }) },
      include: {
        candidate: { select: { id: true, name: true, email: true } },
        checks: {
          select: {
            id: true,
            type: true,
            status: true,
            finding: true,
            costInPaise: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOneForOrg(orgId: string, id: string) {
    const p = await this.prisma.bgvProfile.findFirst({
      where: { id, orgId },
      omit: { consentIp: false, consentUserAgent: false },
      include: {
        candidate: true,
        offer: { select: { id: true, status: true } },
        checks: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!p) throw new NotFoundException('BGV profile not found');

    const actorIds = Array.from(
      new Set(
        (p.checks ?? []).flatMap((c: any) =>
          Array.isArray(c.response?.overrides)
            ? c.response.overrides
                .map((o: any) => o?.userId)
                .filter((uid: unknown): uid is string => typeof uid === 'string' && uid.length > 0)
            : [],
        ),
      ),
    );
    const actors =
      actorIds.length > 0 && (this.prisma as any).user?.findMany
        ? await this.prisma.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, name: true, email: true },
          })
        : [];
    const actorMap = new Map<string, { name: string | null; email: string | null }>(
      (Array.isArray(actors) ? actors : []).map((u: any) => [
        u.id,
        { name: u.name ?? null, email: u.email ?? null },
      ]),
    );

    if (actorMap.size === 0) return p;

    return {
      ...p,
      checks: p.checks.map((c: any) => {
        if (!Array.isArray(c.response?.overrides)) return c;
        return {
          ...c,
          response: {
            ...c.response,
            overrides: c.response.overrides.map((o: any) => {
              const actor = o?.userId ? actorMap.get(o.userId) : undefined;
              return actor
                ? { ...o, actorName: actor.name || actor.email || o.userId }
                : o;
            }),
          },
        };
      }),
    };
  }

  // ── Consent flow (token-gated) ────────────────────────────────

  private async findRawByConsentToken(token: string) {
    const p = await this.prisma.bgvProfile.findUnique({
      where: { consentToken: token },
      omit: {
        consentOtp: false,
        consentOtpExp: false,
        consentOtpAttempts: false,
      },
      include: {
        organization: { select: { id: true, name: true } },
        offer: BGV_EMPLOYER_SELECT.offer,
        candidate: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            ...BGV_EMPLOYER_SELECT.candidate.select,
          },
        },
        checks: { select: { type: true } },
      },
    });
    if (!p) throw new NotFoundException('Consent record not found');
    return p;
  }

  /** The record to consent to, and the address its codes go to. */
  private async findConsentToSign(token: string) {
    const profile = await this.findRawByConsentToken(token);
    if (profile.status !== BgvProfileStatus.CONSENT_PENDING) {
      throw new BadRequestException(`Consent already ${profile.status}`);
    }
    if ((profile.consentOtpAttempts ?? 0) >= CODE_MAX_ATTEMPTS) {
      throw new BadRequestException(CODE_LOCKED);
    }
    const contact = await this.prisma.bgvProfile.findUniqueOrThrow({
      where: { id: profile.id },
      select: BGV_CONTACT_SELECT,
    });
    const email = bgvContactEmail(contact);
    if (!email) {
      throw new BadRequestException(
        "We don't have an email address to send your code to. Please contact the hiring team.",
      );
    }
    return { profile, email };
  }

  async findByConsentToken(token: string) {
    const p = await this.findRawByConsentToken(token);
    return {
      id: p.id,
      status: p.status,
      retentionDays: p.retentionDays,
      vendor: p.vendor,
      organization: { name: bgvEmployerName(p) },
      candidate: p.candidate
        ? {
            name: p.candidate.name,
            email: this.maskEmail(p.candidate.email),
          }
        : undefined,
      checks: (p.checks ?? []).map((c: any) => ({ type: c.type })),
    };
  }

  async startConsent(token: string, ipAddress: string | undefined) {
    const { profile: p, email } = await this.findConsentToSign(token);
    const now = new Date();
    const otp = randomInt(100000, 1000000).toString();
    // The wait is checked in the write, so repeated clicks send one email
    const saved = await this.prisma.bgvProfile.updateMany({
      where: {
        id: p.id,
        status: BgvProfileStatus.CONSENT_PENDING,
        OR: [
          { consentOtpSentAt: null },
          { consentOtpSentAt: { lt: new Date(now.getTime() - CODE_RESEND_MS) } },
        ],
      },
      data: {
        consentOtp: this.hashConsentOtp(p.id, email, otp),
        consentOtpExp: new Date(now.getTime() + CODE_TTL_MS),
        consentOtpSentAt: now,
      },
    });
    if (saved.count !== 1) {
      throw new BadRequestException('Please wait before requesting another OTP.');
    }

    const hasEmailChannel =
      Boolean(
        process.env.RESEND_API_KEY?.trim() ||
          process.env.BREVO_API_KEY?.trim() ||
          process.env.SENDGRID_API_KEY?.trim(),
      ) && Boolean(this.email);
    const isProd = process.env.NODE_ENV === 'production';

    if (hasEmailChannel && this.email) {
      const safeName = String(p.candidate.name || 'Candidate')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const sent = await this.email.sendEmail(
        email,
        'Your Background Verification Consent OTP',
        `<div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;">
          <h2 style="margin:0 0 12px;color:#0f172a;">Background Verification Consent</h2>
          <p style="color:#475569;font-size:15px;">Hi ${safeName},</p>
          <p style="color:#475569;font-size:15px;">Use the following one-time passcode to authorize your background verification checks. This code expires in 10 minutes.</p>
          <div style="margin:20px 0;padding:14px 20px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;font-size:24px;font-weight:700;letter-spacing:4px;color:#0f172a;text-align:center;">${otp}</div>
          <p style="color:#64748b;font-size:12px;">If you did not initiate this request${ipAddress ? ` (IP: ${ipAddress})` : ''}, you can ignore this email.</p>
        </div>`,
      );
      if (sent === false) {
        // Let them ask again straight away
        await this.prisma.bgvProfile.update({
          where: { id: p.id },
          data: { consentOtp: null, consentOtpExp: null, consentOtpSentAt: null },
        });
        if (isProd) {
          throw new BadRequestException(
            'Could not deliver BGV consent OTP email right now. Please try again in a few minutes.',
          );
        }
        return { sent: false, channel: 'email-failed', expiresInSec: 600 };
      }
      return { sent: true, channel: 'email', expiresInSec: 600 };
    }

    if (isProd) {
      throw new BadRequestException(
        'BGV consent OTP delivery is not configured for production (missing RESEND_API_KEY, BREVO_API_KEY, or SENDGRID_API_KEY).',
      );
    }

    this.logger.warn(
      `[BGV consent OTP dev] candidate=${this.maskEmail(email)} otp=${otp}`,
    );
    return { sent: true, channel: 'console-dev', expiresInSec: 600 };
  }

  async verifyConsent(
    token: string,
    otp: string,
    signedName: string,
    ipAddress: string | undefined,
    userAgent?: string,
  ) {
    const signature = (signedName || '').trim();
    if (signature.length < 2) {
      throw new BadRequestException('Please type your full name to sign.');
    }
    const { profile: p, email } = await this.findConsentToSign(token);
    if (!p.consentOtp || !p.consentOtpExp)
      throw new BadRequestException('OTP not yet sent');
    if (p.consentOtpExp < new Date())
      throw new BadRequestException('OTP expired — request a new one');

    // Counted before it is checked, so guesses sent at the same time can't pass the limit
    const counted = await this.prisma.bgvProfile.updateMany({
      where: {
        id: p.id,
        consentOtp: p.consentOtp,
        consentOtpAttempts: { lt: CODE_MAX_ATTEMPTS },
      },
      data: { consentOtpAttempts: { increment: 1 } },
    });
    if (counted.count !== 1) {
      throw new BadRequestException(
        'This code no longer works. Please use the latest one we emailed you.',
      );
    }
    const entered = Buffer.from(this.hashConsentOtp(p.id, email, otp || ''));
    const expected = Buffer.from(p.consentOtp);
    if (entered.length !== expected.length || !timingSafeEqual(entered, expected)) {
      throw new BadRequestException(
        (p.consentOtpAttempts ?? 0) + 1 >= CODE_MAX_ATTEMPTS ? CODE_LOCKED : 'Invalid OTP',
      );
    }

    const now = new Date();
    const signed = await this.prisma.bgvProfile.updateMany({
      where: { id: p.id, status: BgvProfileStatus.CONSENT_PENDING, consentOtp: p.consentOtp },
      data: {
        consentedAt: now,
        consentSignedName: signature,
        consentNoticeVersion: BGV_CONSENT_NOTICE_VERSION,
        consentIp: ipAddress ?? null,
        consentUserAgent: userAgent?.slice(0, 500) ?? null,
        consentIpHash: ipAddress ? createHash('sha256').update(ipAddress).digest('hex') : null,
        consentOtp: null,
        consentOtpExp: null,
        status: BgvProfileStatus.IN_PROGRESS,
        startedAt: now,
      },
    });
    // A double click must not start the checks twice
    if (signed.count !== 1) {
      throw new BadRequestException('Consent already recorded');
    }
    // Queue first round of checks
    await this.queue.enqueue('bgv.start', { profileId: p.id, signedName: signature });
    return { ok: true };
  }

  // ── Vendor orchestration ──────────────────────────────────────

  async dispatchPendingChecks(profileId: string) {
    const profile = await this.prisma.bgvProfile.findUnique({
      where: { id: profileId },
      include: {
        candidate: true,
        checks: { where: { status: BgvCheckStatus.QUEUED } },
      },
    });
    if (!profile || profile.checks.length === 0) return;

    const provider = this.router.byVendor(profile.vendor);
    let vendorRefId = profile.vendorRefId;
    if (!vendorRefId) {
      try {
        const r = await provider.initiateProfile({
          candidate: {
            fullName: profile.candidate.name,
            email: profile.candidate.email,
            phone: profile.candidate.phone ?? undefined,
          },
          orgRefId: profile.orgId,
        });
        vendorRefId = r.vendorRefId;
        await this.prisma.bgvProfile.update({
          where: { id: profile.id },
          data: { vendorRefId },
        });
      } catch (err) {
        const reason =
          err instanceof Error ? err.message : 'Vendor profile initiation failed';
        this.logger.warn(
          `BGV vendor initiateProfile failed for profile ${profile.id}: ${reason}`,
        );
        await this.prisma.bgvCheck.updateMany({
          where: { id: { in: profile.checks.map((c) => c.id) } },
          data: {
            status: BgvCheckStatus.FAILED,
            failureReason: reason,
          },
        });
        return;
      }
    }

    for (const check of profile.checks) {
      try {
        const r = await provider.submitCheck({
          vendorProfileRefId: vendorRefId,
          type: check.type,
          payload: {
            candidateName: profile.candidate.name,
            email: profile.candidate.email,
          },
        });
        await this.prisma.bgvCheck.update({
          where: { id: check.id },
          data: {
            status: BgvCheckStatus.IN_PROGRESS,
            vendorRefId: r.vendorCheckRefId,
            startedAt: new Date(),
          },
        });
      } catch (err) {
        this.logger.error(`Failed to submit check ${check.id}: ${err}`);
        await this.prisma.bgvCheck.update({
          where: { id: check.id },
          data: {
            status: BgvCheckStatus.FAILED,
            failureReason: err instanceof Error ? err.message : 'Unknown error',
            retryCount: { increment: 1 },
          },
        });
      }
    }
  }

  async pollOpenChecks() {
    const open = await this.prisma.bgvCheck.findMany({
      where: { status: BgvCheckStatus.IN_PROGRESS, vendorRefId: { not: null } },
      include: { profile: { include: { candidate: true } } },
      take: 100,
    });
    for (const check of open) {
      try {
        const provider = this.router.byVendor(check.profile.vendor);
        const status = await provider.getCheckStatus(check.vendorRefId!);
        await this.applyVendorStatus(check.id, status);
      } catch (err) {
        this.logger.warn(`Poll failed for check ${check.id}: ${err}`);
      }
    }
  }

  async applyVendorStatus(
    checkId: string,
    status: {
      status: string;
      finding?: string;
      reportUrl?: string;
      rawResponse?: unknown;
      failureReason?: string;
      costInPaise?: number;
    },
  ) {
    const check = await this.prisma.bgvCheck.findUnique({
      where: { id: checkId },
      include: { profile: { include: { candidate: true } } },
    });
    if (!check) return;

    const finishing =
      status.status === 'COMPLETED' ||
      status.status === 'FAILED' ||
      status.status === 'CANCELLED';

    let finding: BgvFinding = (status.finding as BgvFinding) ?? check.finding;
    if (status.status === 'COMPLETED' && status.rawResponse) {
      const hits = detectDiscrepancies(check.type, status.rawResponse, {
        name: check.profile.candidate.name,
      });
      if (hits.length > 0) {
        finding = findingFromHits(hits);
        await this.maybeOpenDiscrepancyTicket(
          check.profile.id,
          check.profile.orgId,
          check.type,
          hits,
        );
      }
    }

    await this.prisma.bgvCheck.update({
      where: { id: checkId },
      data: {
        status: status.status as BgvCheckStatus,
        finding,
        reportUrl: status.reportUrl ?? check.reportUrl,
        response: (status.rawResponse ?? null) as any,
        failureReason: status.failureReason ?? check.failureReason,
        costInPaise: status.costInPaise ?? check.costInPaise,
        completedAt: finishing ? new Date() : check.completedAt,
      },
    });

    await this.maybeFinalizeProfile(check.profileId);
  }

  private async generateProfileAiSummary(profile: {
    orgId: string;
    vendor: BgvVendor;
    candidate: { name: string; email: string };
    checks: Array<{
      type: BgvCheckType;
      status: BgvCheckStatus;
      finding: BgvFinding;
      reportUrl?: string | null;
      response?: unknown;
    }>;
  }, risk: BgvRiskScore): Promise<BgvAiSummary | null> {
    try {
      return await this.ai.summarise({
        orgId: profile.orgId,
        candidate: profile.candidate,
        profile: { riskScore: risk, vendor: profile.vendor },
        checks: profile.checks.map((c) => ({
          type: c.type,
          status: c.status,
          finding: c.finding,
          reportUrl: c.reportUrl,
          response: c.response,
        })),
      });
    } catch (err) {
      this.logger.warn(`AI summarise failed: ${err}`);
      return null;
    }
  }

  private computeRiskScore(
    checks: Array<{ type: BgvCheckType; status: BgvCheckStatus; finding: BgvFinding }>,
  ): { risk: BgvRiskScore; discrepancyCount: number } {
    const discrepancyCount = checks.filter(
      (c) => c.finding === BgvFinding.DISCREPANCY,
    ).length;
    const failedCount = checks.filter(
      (c) => c.status === BgvCheckStatus.FAILED,
    ).length;

    let risk: BgvRiskScore = BgvRiskScore.GREEN;
    if (
      discrepancyCount > 2 ||
      checks.some(
        (c) =>
          c.type === BgvCheckType.CRIMINAL_COURT &&
          c.finding === BgvFinding.DISCREPANCY,
      )
    ) {
      risk = BgvRiskScore.RED;
    } else if (discrepancyCount > 0 || failedCount > 0) {
      risk = BgvRiskScore.AMBER;
    }
    return { risk, discrepancyCount };
  }

  private async maybeFinalizeProfile(profileId: string) {
    const profile = await this.prisma.bgvProfile.findUnique({
      where: { id: profileId },
      include: {
        checks: true,
        candidate: { select: { name: true, email: true } },
      },
    });
    if (!profile) return;

    const allDone = profile.checks.every(
      (c) =>
        c.status === BgvCheckStatus.COMPLETED ||
        c.status === BgvCheckStatus.FAILED ||
        c.status === BgvCheckStatus.CANCELLED,
    );
    if (!allDone) return;
    if (profile.status === BgvProfileStatus.CANCELLED) return;

    const { risk, discrepancyCount } = this.computeRiskScore(profile.checks);
    const aiSummary = await this.generateProfileAiSummary(profile, risk);

    await this.prisma.bgvProfile.update({
      where: { id: profileId },
      data: {
        status:
          discrepancyCount > 0
            ? BgvProfileStatus.NEEDS_REVIEW
            : BgvProfileStatus.COMPLETED,
        riskScore: risk,
        completedAt: new Date(),
        aiSummary: (aiSummary ?? null) as any,
      },
    });

    // Hand off to joining when GREEN + linked offer
    if (risk === BgvRiskScore.GREEN && profile.offerId) {
      try {
        const j = await this.prisma.candidateJoining.findUnique({
          where: { offerId: profile.offerId },
        });
        if (j && j.status !== 'READY_TO_JOIN') {
          await this.prisma.candidateJoining.update({
            where: { id: j.id },
            data: { status: 'READY_TO_JOIN' },
          });
        }
      } catch (err) {
        this.logger.warn(`Could not auto-advance joining: ${err}`);
      }
    }
  }

  private async maybeOpenDiscrepancyTicket(
    profileId: string,
    orgId: string,
    checkType: BgvCheckType,
    hits: Array<{ rule: string; severity: string; message: string }>,
  ) {
    const high = hits.find((h) => h.severity === 'HIGH');
    const priority: TicketPriority = high
      ? TicketPriority.HIGH
      : TicketPriority.MEDIUM;
    await this.prisma.supportTicket.create({
      data: {
        orgId,
        title: `BGV discrepancy: ${checkType}`,
        description: hits
          .map((h) => `[${h.severity}] ${h.rule}: ${h.message}`)
          .join('\n'),
        category: TicketCategory.BGV_DISCREPANCY,
        priority,
        reportedBy: 'system',
        tags: ['bgv', `profile:${profileId}`] as any,
      },
    });
  }

  // ── HR overrides ──────────────────────────────────────────────

  async overrideFinding(
    orgId: string,
    checkId: string,
    userId: string,
    finding: BgvFinding,
    justification: string,
  ) {
    const check = await this.prisma.bgvCheck.findFirst({
      where: { id: checkId, profile: { orgId } },
    });
    if (!check) throw new NotFoundException('Check not found');
    const audit = (check.response as any) ?? {};
    audit.overrides = audit.overrides ?? [];
    audit.overrides.push({
      userId,
      from: check.finding,
      to: finding,
      justification,
      at: new Date().toISOString(),
    });
    await this.prisma.bgvCheck.update({
      where: { id: checkId },
      data: {
        finding,
        status: BgvCheckStatus.COMPLETED,
        completedAt: check.completedAt ?? new Date(),
        failureReason: null,
        response: audit as any,
      },
    });
    await this.maybeFinalizeProfile(check.profileId);
    return this.prisma.bgvCheck.findUnique({ where: { id: checkId } });
  }

  async retryFailedCheck(orgId: string, checkId: string) {
    const check = await this.prisma.bgvCheck.findFirst({
      where: { id: checkId, profile: { orgId } },
    });
    if (!check) throw new NotFoundException('Check not found');
    if (check.retryCount >= 3)
      throw new BadRequestException(
        'Max auto-retries reached; manual override required',
      );
    await this.prisma.bgvCheck.update({
      where: { id: checkId },
      data: { status: BgvCheckStatus.QUEUED, failureReason: null },
    });
    await this.dispatchPendingChecks(check.profileId);
    return this.prisma.bgvCheck.findUnique({ where: { id: checkId } });
  }

  async cancelProfile(orgId: string, profileId: string, reason: string) {
    await this.findOneForOrg(orgId, profileId);
    return this.prisma.bgvProfile.update({
      where: { id: profileId },
      data: {
        status: BgvProfileStatus.CANCELLED,
        aiSummary: {
          overall_recommendation: 'CANCELLED',
          executive_summary: `Background verification cancelled: ${reason}`,
          key_findings: [],
          discrepancies: [],
          cancelledReason: reason,
          cancelledAt: new Date().toISOString(),
        } as any,
      },
    });
  }

  async regenerateAiSummary(orgId: string, profileId: string) {
    const profile = await this.findOneForOrg(orgId, profileId);
    if (profile.status === BgvProfileStatus.CANCELLED) {
      throw new BadRequestException(
        'Cannot regenerate AI summary for a cancelled BGV profile.',
      );
    }
    const allDone = profile.checks.every(
      (c) =>
        c.status === BgvCheckStatus.COMPLETED ||
        c.status === BgvCheckStatus.FAILED ||
        c.status === BgvCheckStatus.CANCELLED,
    );
    if (!allDone || profile.checks.length === 0) {
      throw new BadRequestException(
        'Wait for all verification checks to finish before regenerating AI summary.',
      );
    }

    const { risk } = this.computeRiskScore(profile.checks);
    const aiSummary = await this.generateProfileAiSummary(profile, risk);
    if (aiSummary) {
      await this.prisma.bgvProfile.update({
        where: { id: profileId },
        data: {
          riskScore: risk,
          aiSummary: aiSummary as any,
        },
      });
    }
    return this.findOneForOrg(orgId, profileId);
  }

  // ── Cost report ───────────────────────────────────────────────

  async costReport(orgId: string, opts: { from?: Date; to?: Date } = {}) {
    const checks = await this.prisma.bgvCheck.findMany({
      where: {
        profile: { orgId },
        ...(opts.from || opts.to
          ? {
              completedAt: {
                ...(opts.from && { gte: opts.from }),
                ...(opts.to && { lte: opts.to }),
              },
            }
          : {}),
      },
      select: {
        type: true,
        costInPaise: true,
        profileId: true,
        profile: { select: { candidateId: true } },
      },
    });

    const byType: Record<string, number> = {};
    const byCandidate: Record<string, number> = {};
    let total = 0;
    for (const c of checks) {
      const cost = c.costInPaise ?? 0;
      total += cost;
      byType[c.type] = (byType[c.type] ?? 0) + cost;
      byCandidate[c.profile.candidateId] =
        (byCandidate[c.profile.candidateId] ?? 0) + cost;
    }
    return {
      currency: 'INR',
      totalPaise: total,
      totalRupees: total / 100,
      byType: Object.entries(byType).map(([type, paise]) => ({ type, paise })),
      candidatesCount: Object.keys(byCandidate).length,
    };
  }
}

function providerToEnum(name: string): BgvVendor {
  switch (name.toLowerCase()) {
    case 'ongrid':
      return BgvVendor.ONGRID;
    case 'idfy':
      return BgvVendor.IDFY;
    case 'springverify':
      return BgvVendor.SPRINGVERIFY;
    case 'authbridge':
    default:
      return BgvVendor.AUTHBRIDGE;
  }
}

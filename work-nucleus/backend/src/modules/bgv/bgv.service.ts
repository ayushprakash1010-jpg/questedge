import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  BgvCheckStatus,
  BgvCheckType,
  BgvFinding,
  BgvProfileStatus,
  BgvRiskScore,
  BgvVendor,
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
import { BoundedTtlMap } from '../../common/cache/bounded-ttl-map';
import {
  BGV_EMPLOYER_SELECT,
  bgvEmployerName,
  OFFER_EMPLOYER_SELECT,
} from '../../common/employer-snapshot';

@Injectable()
export class BgvService {
  private readonly logger = new Logger(BgvService.name);
  private static readonly OTP_RESEND_COOLDOWN_MS = 30_000;
  private static readonly OTP_STATE_TTL_MS = 24 * 60 * 60 * 1000;
  private static readonly OTP_BATCH_ATTEMPTS = 5;
  private static readonly OTP_MAX_TOTAL_ATTEMPTS = 10;
  private readonly otpFailedAttempts = new BoundedTtlMap<string, number>(
    5000,
    BgvService.OTP_STATE_TTL_MS,
  );
  private readonly otpLastSentAt = new BoundedTtlMap<string, number>(
    5000,
    BgvService.OTP_RESEND_COOLDOWN_MS,
  );

  private maskEmail(email?: string | null): string {
    if (!email || !email.includes('@')) return '***';
    const [local, domain] = email.split('@');
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***@${domain}`;
  }

  private hashConsentOtp(profileId: string, otp: string): string {
    return createHash('sha256')
      .update(`bgv-otp:${profileId}:${otp.trim()}`)
      .digest('hex');
  }

  private verifyOtpMatch(profileId: string, suppliedOtp: string, storedOtp: string): boolean {
    const cleanSupplied = (suppliedOtp || '').trim();
    if (!cleanSupplied || !storedOtp) return false;
    const candidateValue =
      storedOtp.length === 64
        ? this.hashConsentOtp(profileId, cleanSupplied)
        : cleanSupplied;
    const bufA = Buffer.from(candidateValue, 'utf8');
    const bufB = Buffer.from(storedOtp, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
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

    if (
      this.email?.sendNotificationEmail &&
      candidate.email &&
      !candidate.email.toLowerCase().endsWith('@placeholder.com') &&
      !candidate.email.toLowerCase().endsWith('@questedge.internal')
    ) {
      Promise.resolve(
        this.email.sendNotificationEmail(
          candidate.email,
          'Action Required: Background Verification Consent',
          `Hi ${candidate.name || 'there'}, please review and authorize your background verification checks using the secure link below. You will verify your consent with a one-time email code.`,
          `/bgv/consent/${encodeURIComponent(consentToken)}`,
        ),
      ).catch((err) =>
        this.logger.warn(
          `Failed to send BGV consent link email for profile ${profile.id}: ${err?.message || err}`,
        ),
      );
    }

    return profile;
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
    const p = await this.findRawByConsentToken(token);
    if (p.status !== BgvProfileStatus.CONSENT_PENDING) {
      throw new BadRequestException(`Consent already ${p.status}`);
    }
    if (
      (this.otpFailedAttempts.get(p.id) || 0) >=
      BgvService.OTP_MAX_TOTAL_ATTEMPTS
    ) {
      throw new BadRequestException(
        'Too many failed OTP attempts. Please ask HR to re-issue your BGV consent link.',
      );
    }
    const lastSent = this.otpLastSentAt.get(p.id) || 0;
    if (lastSent > 0 && Date.now() - lastSent < BgvService.OTP_RESEND_COOLDOWN_MS) {
      throw new BadRequestException(
        'Please wait before requesting another OTP.',
      );
    }
    const otp = randomInt(100000, 999999).toString();
    const exp = new Date(Date.now() + 10 * 60 * 1000);
    await this.prisma.bgvProfile.update({
      where: { id: p.id },
      data: { consentOtp: this.hashConsentOtp(p.id, otp), consentOtpExp: exp },
    });
    this.otpLastSentAt.set(p.id, Date.now());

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
        p.candidate.email,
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
      `[BGV consent OTP dev] candidate=${p.candidate.email} otp=${otp}`,
    );
    return { sent: true, channel: 'console-dev', expiresInSec: 600 };
  }

  async verifyConsent(
    token: string,
    otp: string,
    signedName: string,
    ipAddress: string | undefined,
  ) {
    const p = await this.findRawByConsentToken(token);
    if (p.status !== BgvProfileStatus.CONSENT_PENDING) {
      throw new BadRequestException(`Consent already ${p.status}`);
    }
    if (
      (this.otpFailedAttempts.get(p.id) || 0) >=
      BgvService.OTP_MAX_TOTAL_ATTEMPTS
    ) {
      throw new BadRequestException(
        'Too many failed OTP attempts. Please ask HR to re-issue your BGV consent link.',
      );
    }
    if (!p.consentOtp || !p.consentOtpExp)
      throw new BadRequestException('OTP not yet sent');
    if (p.consentOtpExp < new Date())
      throw new BadRequestException('OTP expired — request a new one');
    if (!this.verifyOtpMatch(p.id, otp, p.consentOtp)) {
      const nextAttempts = (this.otpFailedAttempts.get(p.id) || 0) + 1;
      this.otpFailedAttempts.set(p.id, nextAttempts);
      if (nextAttempts % BgvService.OTP_BATCH_ATTEMPTS === 0) {
        await this.prisma.bgvProfile.update({
          where: { id: p.id },
          data: { consentOtp: null, consentOtpExp: null },
        });
        throw new BadRequestException(
          nextAttempts >= BgvService.OTP_MAX_TOTAL_ATTEMPTS
            ? 'Too many failed OTP attempts. Please ask HR to re-issue your BGV consent link.'
            : 'Too many failed OTP attempts. Please request a new OTP.',
        );
      }
      throw new BadRequestException('Invalid OTP');
    }
    this.otpFailedAttempts.delete(p.id);
    this.otpLastSentAt.delete(p.id);

    const ipHash = ipAddress
      ? createHash('sha256').update(ipAddress).digest('hex')
      : null;
    await this.prisma.bgvProfile.update({
      where: { id: p.id },
      data: {
        consentedAt: new Date(),
        consentIpHash: ipHash,
        consentOtp: null,
        consentOtpExp: null,
        status: BgvProfileStatus.IN_PROGRESS,
        startedAt: new Date(),
      },
    });
    // Queue first round of checks
    await this.queue.enqueue('bgv.start', { profileId: p.id, signedName });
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

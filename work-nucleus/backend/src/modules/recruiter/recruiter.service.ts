import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateVerificationRequestDto,
} from './dto/verification-request.dto';
import {
  CreateRecruiterProfileDto,
  UpdateRecruiterProfileDto,
} from './dto/recruiter-profile.dto';
import { Prisma, RecruiterProfile as RecruiterProfileRow } from '@prisma/client';
import { accountEmailFields, isPlaceholderEmail } from '../../common/account-email';
import {
  MANDATE_PUBLIC_EMPLOYER_SELECT,
  sanitizeMandateEmployer,
  sanitizeNestedMandateEmployer,
} from '../../common/organization-profile';
import { AiScreeningService } from '../ai-screening/ai-screening.service';
import { averageDays, dateReferredHires } from '../analytics/analytics.service';
import { FileUploadService } from '../file-upload/file-upload.service';
import { Auth0JwtStrategy } from '../../auth/strategies/auth0-jwt.strategy';
import { BoundedTtlMap } from '../../common/cache/bounded-ttl-map';
import {
  buildResumeDownloadFilename,
  healDemoHeadlineRecord,
} from '../../common/candidate-profile.util';
import {
  RewardTotals,
  rewardTotalsByCurrency,
  rupeeRewards,
  rupeesIn,
  totalsByCurrency,
} from '../../common/reward-totals';

/** A profile as queries return it: the unconfirmed email is left out unless asked for. */
type RecruiterProfile = Omit<RecruiterProfileRow, 'unverifiedEmail'>;

export interface RecruiterDashboard {
  profile: RecruiterProfile;
  stats: {
    activeMandates: number;
    totalReferrals: number;
    pendingConsents: number;
    activePipeline: number;
    /** Rupees only, like pendingEarnings and rewardBreakdown. See rewardsByCurrency. */
    totalEarnings: number;
    pendingEarnings: number;
    placementSuccessRate: number;
    reputationTier: string;
  };
  funnel?: {
    referred: number;
    consented: number;
    screened: number;
    interviewed: number;
    hired: number;
    rates: {
      referredToConsented: number;
      consentedToScreened: number;
      screenedToInterviewed: number;
      interviewedToHired: number;
      overallConversion: number;
    };
  };
  timeToHire?: {
    avgDays: number;
    hiredCount: number;
  };
  rewardBreakdown?: {
    potential: number;
    eligible: number;
    pendingApproval: number;
    approved: number;
    paid: number;
    totalEarned: number;
    avgPerHire: number;
  };
  /** The same money for every currency the scout has rewards in. */
  rewardsByCurrency?: RewardTotals[];
  recentReferrals: any[];
  topMandates: any[];
  monthlyReferrals: { name: string; count: number }[];
}

export function calculateReputationTier(
  successfulPlacements: number,
): 'PLATINUM' | 'GOLD' | 'SILVER' | 'BRONZE' {
  if (successfulPlacements >= 50) return 'PLATINUM';
  if (successfulPlacements >= 10) return 'GOLD';
  if (successfulPlacements >= 3) return 'SILVER';
  return 'BRONZE';
}

@Injectable()
export class RecruiterService {
  private readonly pendingResumeEvals = new BoundedTtlMap<
    string,
    Prisma.InputJsonValue
  >(1000, 30 * 60 * 1000);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly aiScreening?: AiScreeningService,
    @Optional() private readonly fileUpload?: FileUploadService,
  ) {}

  consumePendingResumeEval(
    auth0Sub?: string,
    consume = true,
  ): Prisma.InputJsonValue | undefined {
    if (!auth0Sub) return undefined;
    const cached = this.pendingResumeEvals.get(auth0Sub);
    if (cached !== undefined && consume) {
      this.pendingResumeEvals.delete(auth0Sub);
    }
    return cached;
  }

  private sanitizeAiResumeEval(
    raw: unknown,
  ): Prisma.InputJsonValue | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return undefined;
    }
    const obj = raw as Record<string, unknown>;
    const num = Number(obj.readinessScore);
    const readinessScore = Number.isFinite(num)
      ? Math.min(100, Math.max(0, Math.round(num)))
      : 0;
    const toStringArray = (val: unknown, limit: number, maxLen: number) =>
      Array.isArray(val)
        ? val
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim().slice(0, maxLen))
            .slice(0, limit)
        : [];
    return {
      readinessScore,
      domainFocus:
        typeof obj.domainFocus === 'string'
          ? obj.domainFocus.trim().slice(0, 120)
          : '',
      suggestedNiches: toStringArray(obj.suggestedNiches, 6, 80),
      strengths: toStringArray(obj.strengths, 5, 180),
      summary:
        typeof obj.summary === 'string'
          ? obj.summary.trim().slice(0, 600)
          : '',
      evaluatedAt:
        typeof obj.evaluatedAt === 'string' && obj.evaluatedAt.trim()
          ? obj.evaluatedAt.trim().slice(0, 64)
          : new Date().toISOString(),
      isAiGenerated: Boolean(obj.isAiGenerated),
    } as Prisma.InputJsonValue;
  }

  // ── Profile CRUD ────────────────────────────────────────────────

  /** `unverifiedEmail` is what the scout typed at sign-up, while `email` is still a placeholder. */
  async createProfile(
    auth0Sub: string,
    email: string,
    dto: CreateRecruiterProfileDto,
    isEmailVerified = false,
    unverifiedEmail?: string,
  ): Promise<RecruiterProfile> {
    const cleanEmail =
      email && !isPlaceholderEmail(email) ? email.toLowerCase().trim() : null;
    // Only a confirmed address goes in `email`, because later sign-ins are matched on it
    const emailFields = accountEmailFields(
      `${auth0Sub}@placeholder.com`,
      cleanEmail ?? unverifiedEmail,
      Boolean(cleanEmail) && isEmailVerified,
    );

    let existing = await this.prisma.recruiterProfile.findUnique({
      where: { auth0Sub },
    });

    if (!existing && cleanEmail) {
      const existingByEmail = await this.prisma.recruiterProfile.findFirst({
        where: { email: cleanEmail },
      });
      if (existingByEmail) {
        // Prevent account takeover: only relink an email match when Auth0 confirmed verification.
        if (!isEmailVerified) {
          throw new ConflictException(
            'A talent scout account with this email already exists. Please verify your email or sign in with your original account.',
          );
        }
        existing = existingByEmail;
      }
    }

    if (existing) {
      const sanitizedEval = this.sanitizeAiResumeEval(dto.aiResumeEval);
      // Idempotent upsert: if the profile already exists, update it with the new onboarding details
      const updated = await this.prisma.recruiterProfile.update({
        where: { id: existing.id },
        data: {
          auth0Sub,
          ...(cleanEmail && isEmailVerified
            ? { email: cleanEmail, unverifiedEmail: null }
            : isPlaceholderEmail(existing.email) && emailFields.unverifiedEmail
              ? { unverifiedEmail: emailFields.unverifiedEmail }
              : {}),
          name: dto.name || existing.name,
          phone: dto.phone ?? existing.phone,
          headline: dto.headline ?? existing.headline,
          bio: dto.bio ?? existing.bio,
          portfolioUrl: dto.portfolioUrl ?? existing.portfolioUrl,
          avatarUrl: dto.avatarUrl ?? existing.avatarUrl,
          specializations: (dto.specializations ?? (existing.specializations as any)) ?? [],
          experienceYears: dto.experienceYears ?? existing.experienceYears,
          linkedinUrl: dto.linkedinUrl ?? existing.linkedinUrl,
          ...(sanitizedEval ? { aiResumeEval: sanitizedEval } : {}),
        },
      });
      Auth0JwtStrategy.invalidateCache(auth0Sub);
      this.pendingResumeEvals.delete(auth0Sub);
      return updated;
    }

    if (this.prisma.user) {
      const existingUser = await this.prisma.user.findUnique({
        where: { auth0Sub },
      });
      if (existingUser) {
        throw new ConflictException('User is already registered as a company user');
      }
    }

    if (this.prisma.candidateProfile) {
      const existingCandidate = await this.prisma.candidateProfile.findUnique({
        where: { auth0Sub },
      });
      if (existingCandidate) {
        throw new ConflictException('User is already registered as a candidate');
      }
    }

    const sanitizedEval = this.sanitizeAiResumeEval(dto.aiResumeEval);

    const created = await this.prisma.recruiterProfile.create({
      data: {
        auth0Sub,
        ...emailFields,
        name: dto.name,
        phone: dto.phone,
        headline: dto.headline,
        bio: dto.bio,
        portfolioUrl: dto.portfolioUrl,
        avatarUrl: dto.avatarUrl,
        specializations: dto.specializations ?? [],
        experienceYears: dto.experienceYears,
        linkedinUrl: dto.linkedinUrl,
        ...(sanitizedEval ? { aiResumeEval: sanitizedEval } : {}),
      },
    });
    Auth0JwtStrategy.invalidateCache(auth0Sub);
    this.pendingResumeEvals.delete(auth0Sub);
    return created;
  }

  async updateProfile(
    recruiterId: string,
    dto: UpdateRecruiterProfileDto,
  ): Promise<RecruiterProfile> {
    const profile = await this.findById(recruiterId);
    const sanitizedEval = this.sanitizeAiResumeEval(dto.aiResumeEval);

    const updated = await this.prisma.recruiterProfile.update({
      where: { id: profile.id },
      data: {
        name: dto.name,
        phone: dto.phone,
        headline: dto.headline,
        bio: dto.bio,
        portfolioUrl: dto.portfolioUrl,
        avatarUrl: dto.avatarUrl,
        specializations: dto.specializations ?? undefined,
        experienceYears: dto.experienceYears,
        linkedinUrl: dto.linkedinUrl,
        ...(sanitizedEval ? { aiResumeEval: sanitizedEval } : {}),
      },
    });
    if (profile.auth0Sub) {
      Auth0JwtStrategy.invalidateCache(profile.auth0Sub);
      this.pendingResumeEvals.delete(profile.auth0Sub);
    }
    return updated;
  }

  async analyzeResume(text: string, auth0Sub?: string) {
    const analysis = this.aiScreening
      ? await this.aiScreening.analyzeRecruiterResume(text)
      : {
          parsedProfile: {},
          scoutEvaluation: {
            readinessScore: 60,
            domainFocus: 'General Talent & Referral Network',
            suggestedNiches: [],
            strengths: ['Resume uploaded for Talent Scout onboarding'],
            summary: 'Resume processed for Talent Scout setup.',
            evaluatedAt: new Date().toISOString(),
            isAiGenerated: false,
          },
        };
    if (auth0Sub && analysis?.scoutEvaluation) {
      const sanitized = this.sanitizeAiResumeEval(analysis.scoutEvaluation);
      if (sanitized) {
        this.pendingResumeEvals.set(auth0Sub, sanitized);
      }
    }
    return analysis;
  }

  async uploadMyResume(
    recruiterIdOrSub: string,
    file: Express.Multer.File,
  ): Promise<{ resumeUrl: string; message: string }> {
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }
    if (!this.fileUpload) {
      throw new BadRequestException('Resume storage service is not available');
    }
    const profile = await this.findById(recruiterIdOrSub);
    const resumeKey = await this.fileUpload.uploadResume(
      file,
      `recruiter-${profile.id}`,
    );

    await this.prisma.recruiterProfile.update({
      where: { id: profile.id },
      data: { resumeUrl: resumeKey },
    });

    // Also keep an existing self-apply CandidateProfile resume link in sync if present
    if (profile.auth0Sub && this.prisma.candidateProfile) {
      await this.prisma.candidateProfile
        .updateMany({
          where: { auth0Sub: profile.auth0Sub },
          data: { resumeUrl: resumeKey },
        })
        .catch(() => undefined);
    }

    return { resumeUrl: resumeKey, message: 'Resume uploaded successfully' };
  }

  async getMyResumeUrl(recruiterIdOrSub: string): Promise<{
    url: string;
    expiresInSeconds: number;
  }> {
    if (!this.fileUpload) {
      throw new BadRequestException('Resume storage service is not available');
    }
    const profile = await this.findById(recruiterIdOrSub);
    if (!profile.resumeUrl) {
      throw new NotFoundException('No resume uploaded for this scout profile.');
    }
    if (
      profile.resumeUrl.startsWith('http://') ||
      profile.resumeUrl.startsWith('https://')
    ) {
      return { url: profile.resumeUrl, expiresInSeconds: 3600 };
    }
    if (
      !profile.resumeUrl.startsWith('resumes/') ||
      profile.resumeUrl.includes('..') ||
      profile.resumeUrl.includes('\\')
    ) {
      throw new BadRequestException('Invalid resume storage key.');
    }
    const url = await this.fileUpload.getPresignedUrl(
      profile.resumeUrl,
      buildResumeDownloadFilename(profile.name, profile.resumeUrl, 'Scout'),
    );
    return { url, expiresInSeconds: 3600 };
  }

  async getMyProfile(
    recruiterId: string,
  ): Promise<RecruiterProfile & { _count: any }> {
    const profile = await this.findById(recruiterId);
    const withCount = await this.prisma.recruiterProfile.findUnique({
      where: { id: profile.id },
      include: {
        _count: {
          select: { referrals: true, participations: true, rewards: true },
        },
      },
    });

    return withCount || (profile as any);
  }

  async getPublicProfile(recruiterId: string) {
    const profile = await this.prisma.recruiterProfile.findUnique({
      where: { id: recruiterId },
      select: {
        id: true,
        name: true,
        headline: true,
        specializations: true,
        experienceYears: true,
        linkedinUrl: true,
        isVerified: true,
        _count: { select: { referrals: true } },
      },
    });

    if (!profile || !profile)
      throw new NotFoundException('Talent scout not found.');
    return profile;
  }

  // ── Dashboard aggregation ───────────────────────────────────────

  async getDashboard(recruiterId: string): Promise<RecruiterDashboard> {
    const profile = await this.findById(recruiterId);
    recruiterId = profile.id;

    // Start of the 6-month chart. Day 1 first: on the 29th-31st, setMonth would skip past
    // shorter months
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setDate(1);
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
    sixMonthsAgo.setHours(0, 0, 0, 0);

    // Joined mandates that are still open. Paused, filled and closed ones aren't active
    const activeParticipation: Prisma.MandateParticipationWhereInput = {
      recruiterId,
      status: 'ACTIVE',
      mandate: { status: 'ACTIVE' },
    };

    const [
      activeMandates,
      referralsByStatus,
      recentReferrals,
      topMandates,
      earningsByStatus,
      historicalReferrals,
    ] = await Promise.all([
      // Count active mandates recruiter is working on
      this.prisma.mandateParticipation.count({ where: activeParticipation }),

      // Referral counts grouped by status
      this.prisma.referral.groupBy({
        by: ['status'],
        where: { recruiterId },
        _count: { status: true },
      }),

      // 10 most recent referrals
      this.prisma.referral.findMany({
        where: { recruiterId },
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: {
          mandate: {
            select: {
              id: true,
              orgId: true,
              title: true,
              ...MANDATE_PUBLIC_EMPLOYER_SELECT,
            },
          },
          candidateProfile: {
            select: { id: true, name: true, headline: true },
          },
        },
      }),

      // Top 5 mandates by referral count
      this.prisma.mandateParticipation.findMany({
        where: activeParticipation,
        take: 5,
        include: {
          mandate: {
            select: {
              id: true,
              orgId: true,
              title: true,
              compensationMin: true,
              compensationMax: true,
              referralRewardAmount: true,
              referralRewardType: true,
              currency: true,
              status: true,
              ...MANDATE_PUBLIC_EMPLOYER_SELECT,
              _count: { select: { referrals: true } },
            },
          },
        },
      }),

      // Reward amounts by status and currency
      this.prisma.rewardTracking.groupBy({
        by: ['status', 'currency'],
        where: { recruiterId },
        _sum: { rewardAmount: true },
        _count: { id: true },
      }),

      // Raw history for charting
      this.prisma.referral.findMany({
        where: {
          recruiterId,
          createdAt: { gte: sixMonthsAgo },
        },
        select: { createdAt: true },
      }),
    ]);

    // Map referral counts
    const refCounts: Record<string, number> = {};
    for (const r of referralsByStatus) {
      refCounts[r.status] = r._count.status;
    }

    const rewardsByCurrency = rewardTotalsByCurrency(earningsByStatus);
    const rupees = rupeeRewards(rewardsByCurrency);

    // Calculate gamified metrics
    const totalReferrals = Object.values(refCounts).reduce((a, b) => a + b, 0);
    const successfulPlacements =
      (refCounts['SELECTED'] ?? 0) + (refCounts['HIRED'] ?? 0);
    const placementSuccessRate =
      totalReferrals > 0
        ? Math.round((successfulPlacements / totalReferrals) * 100)
        : 0;

    const reputationTier = calculateReputationTier(successfulPlacements);

    // Calculate funnel stages and conversion rates
    const consentedCount = Math.max(
      0,
      totalReferrals -
        ((refCounts['PENDING_CONSENT'] ?? 0) +
          (refCounts['CONSENT_REQUESTED'] ?? 0) +
          (refCounts['CANDIDATE_DECLINED'] ?? 0)),
    );
    const screenedCount =
      (refCounts['UNDER_REVIEW'] ?? 0) +
      (refCounts['SHORTLISTED'] ?? 0) +
      (refCounts['INTERVIEW'] ?? 0) +
      (refCounts['SELECTED'] ?? 0) +
      (refCounts['HIRED'] ?? 0);
    const interviewedCount =
      (refCounts['INTERVIEW'] ?? 0) +
      (refCounts['SELECTED'] ?? 0) +
      (refCounts['HIRED'] ?? 0);
    const hiredCount = successfulPlacements;

    // Time-to-hire for recruiter hires
    const hiredRefs = await this.prisma.referral.findMany({
      where: {
        recruiterId,
        status: { in: ['SELECTED', 'HIRED'] },
      },
      select: {
        id: true,
        createdAt: true,
        reward: { select: { eligibleAt: true, hiredAt: true } },
      },
    });
    const hiredApps =
      hiredRefs.length > 0
        ? await this.prisma.candidateApplication.findMany({
            where: {
              referralId: { in: hiredRefs.map((ref) => ref.id) },
              status: 'SELECTED',
              completedAt: { not: null },
            },
            select: { referralId: true, completedAt: true },
          })
        : [];
    const avgTimeToHire = averageDays(
      dateReferredHires(hiredRefs, hiredApps).map((hire) => hire.days),
    );

    // Build monthly chart data
    const monthNames = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    const monthlyDataMap = new Map<string, number>();

    // Initialize last 6 months with 0
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - i);
      const key = `${monthNames[d.getMonth()]} ${d.getFullYear()}`;
      monthlyDataMap.set(key, 0);
    }

    historicalReferrals.forEach((r) => {
      const key = `${monthNames[r.createdAt.getMonth()]} ${r.createdAt.getFullYear()}`;
      if (monthlyDataMap.has(key)) {
        monthlyDataMap.set(key, monthlyDataMap.get(key)! + 1);
      }
    });

    const monthlyReferrals = Array.from(monthlyDataMap.entries()).map(
      ([name, count]) => ({ name, count }),
    );

    return {
      profile,
      stats: {
        activeMandates,
        totalReferrals,
        pendingConsents:
          (refCounts['PENDING_CONSENT'] ?? 0) +
          (refCounts['CONSENT_REQUESTED'] ?? 0),
        activePipeline:
          (refCounts['ACTIVATED'] ?? 0) +
          (refCounts['UNDER_REVIEW'] ?? 0) +
          (refCounts['SHORTLISTED'] ?? 0) +
          (refCounts['INTERVIEW'] ?? 0),
        totalEarnings: rupees.earned,
        pendingEarnings: rupees.potential + rupees.eligible + rupees.pendingApproval,
        placementSuccessRate,
        reputationTier,
      },
      funnel: {
        referred: totalReferrals,
        consented: consentedCount,
        screened: screenedCount,
        interviewed: interviewedCount,
        hired: hiredCount,
        rates: {
          referredToConsented:
            totalReferrals > 0
              ? Math.round((consentedCount / totalReferrals) * 100)
              : 0,
          consentedToScreened:
            consentedCount > 0
              ? Math.round((screenedCount / consentedCount) * 100)
              : 0,
          screenedToInterviewed:
            screenedCount > 0
              ? Math.round((interviewedCount / screenedCount) * 100)
              : 0,
          interviewedToHired:
            interviewedCount > 0
              ? Math.round((hiredCount / interviewedCount) * 100)
              : 0,
          overallConversion:
            totalReferrals > 0
              ? Math.round((hiredCount / totalReferrals) * 100)
              : 0,
        },
      },
      timeToHire: {
        avgDays: avgTimeToHire,
        hiredCount,
      },
      rewardBreakdown: {
        potential: rupees.potential,
        eligible: rupees.eligible,
        pendingApproval: rupees.pendingApproval,
        approved: rupees.approved,
        paid: rupees.paid,
        totalEarned: rupees.earned,
        avgPerHire: rupees.avgPerHire,
      },
      rewardsByCurrency,
      recentReferrals: recentReferrals.map((r) =>
        sanitizeNestedMandateEmployer(r),
      ),
      topMandates: topMandates.map((p) => sanitizeMandateEmployer(p.mandate)),
      monthlyReferrals,
    };
  }

  // ── Admin: Verify recruiter ─────────────────────────────────────

  async verifyRecruiter(recruiterId: string): Promise<RecruiterProfile> {
    await this.findById(recruiterId);

    return this.prisma.recruiterProfile.update({
      where: { id: recruiterId },
      data: { isVerified: true, verifiedAt: new Date() },
    });
  }

  // ── Internal helpers ────────────────────────────────────────────

  async findByAuth0Sub(auth0Sub: string): Promise<RecruiterProfile | null> {
    return this.prisma.recruiterProfile.findUnique({ where: { auth0Sub } });
  }

  private async findById(idOrAuth0Sub: string): Promise<RecruiterProfile> {
    if (!idOrAuth0Sub) throw new NotFoundException('Talent scout profile not found.');
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        idOrAuth0Sub,
      );
    let profile = await this.prisma.recruiterProfile.findFirst({
      where: isUuid
        ? { OR: [{ id: idOrAuth0Sub }, { auth0Sub: idOrAuth0Sub }] }
        : { auth0Sub: idOrAuth0Sub },
    });

    const demoSub = process.env.DEMO_AUTH0_SUB?.trim();
    if (!profile && demoSub && idOrAuth0Sub === demoSub) {
      profile = await this.prisma.recruiterProfile.findFirst({
        where: { isDemoAccount: true },
      });
    }

    if (!profile) throw new NotFoundException('Talent scout profile not found.');
    await healDemoHeadlineRecord(profile, (id, headline) =>
      this.prisma.recruiterProfile.update({ where: { id }, data: { headline } }),
    );
    return profile;
  }

  async getLeaderboard(limit = 10) {
    const safeLimit = Math.min(Math.max(limit || 10, 1), 50);

    // Fetch active, non-demo recruiters with placement counts and approved rewards
    const recruiters = await this.prisma.recruiterProfile.findMany({
      where: {
        isDemoAccount: false,
        isActive: true,
      },
      take: 500,
      include: {
        _count: {
          select: {
            referrals: { where: { status: { in: ['HIRED', 'SELECTED'] } } },
          },
        },
        rewards: {
          where: { status: { in: ['PAID', 'APPROVED'] } },
          select: { rewardAmount: true, currency: true },
        },
      },
    });

    const mapped = recruiters.map((r) => {
      const hiredCount = r._count.referrals;
      const earnings = totalsByCurrency(
        r.rewards.map((reward) => ({ amount: reward.rewardAmount, currency: reward.currency })),
      );
      return {
        id: r.id,
        name: r.name,
        avatarUrl: r.avatarUrl,
        isVerified: r.isVerified,
        reputationTier: calculateReputationTier(hiredCount),
        hiredCount,
        totalEarnings: rupeesIn(earnings),
        earnings,
      };
    });

    // Ranked by rupee earnings, then hires. Other currencies can't be compared without a rate
    mapped.sort(
      (a, b) =>
        b.totalEarnings - a.totalEarnings || b.hiredCount - a.hiredCount,
    );

    return mapped.slice(0, safeLimit);
  }

  // ── P4-01: Verification Workflow & Trust Profile ─────────────────

  /**
   * Compute a weighted trust score (0–100) for a recruiter.
   * Weights: Placements 40%, Tenure 20%, Consent rate 15%, Verified 15%, Profile completeness 10%.
   */
  async computeTrustScore(recruiterId: string): Promise<{
    score: number;
    tier: 'UNVERIFIED' | 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM';
    breakdown: {
      placements: { score: number; weight: number; hiredCount: number };
      tenure: { score: number; weight: number; months: number };
      consentRate: { score: number; weight: number; rate: number };
      verified: { score: number; weight: number; isVerified: boolean };
      profileCompleteness: { score: number; weight: number; pct: number };
    };
  }> {
    const profile = await this.findById(recruiterId);
    recruiterId = profile.id;
    if (!profile) throw new NotFoundException('Talent scout profile not found.');

    // 1. Placement score (0-100, capped at 50 hires = 100)
    const hiredCount = await this.prisma.referral.count({
      where: { recruiterId, status: { in: ['SELECTED', 'HIRED'] } },
    });
    const placementScore = Math.min(100, Math.round((hiredCount / 50) * 100));

    // 2. Tenure score (months since account creation, capped at 24 months = 100)
    const tenureMonths = Math.max(
      0,
      (Date.now() - profile.createdAt.getTime()) / (1000 * 60 * 60 * 24 * 30),
    );
    const tenureScore = Math.min(100, Math.round((tenureMonths / 24) * 100));

    // 3. Consent rate (% of referrals that got candidate consent)
    const totalRefs = await this.prisma.referral.count({
      where: { recruiterId },
    });
    const consentedRefs = await this.prisma.referral.count({
      where: {
        recruiterId,
        status: {
          notIn: [
            'PENDING_CONSENT',
            'CONSENT_REQUESTED',
            'CANDIDATE_DECLINED',
          ],
        },
      },
    });
    const consentRate =
      totalRefs > 0 ? Math.round((consentedRefs / totalRefs) * 100) : 0;
    const consentScore = consentRate; // Already 0-100

    // 4. Verified flag (binary: 0 or 100)
    const verifiedScore = profile.isVerified ? 100 : 0;

    // 5. Profile completeness
    const completenessFields = [
      profile.name,
      profile.phone,
      profile.headline,
      profile.bio,
      profile.linkedinUrl,
      profile.avatarUrl,
      profile.experienceYears !== null ? 'y' : null,
      Array.isArray(profile.specializations) &&
      (profile.specializations as any[]).length > 0
        ? 'y'
        : null,
    ];
    const filledCount = completenessFields.filter(Boolean).length;
    const completenessPct = Math.round(
      (filledCount / completenessFields.length) * 100,
    );
    const completenessScore = completenessPct;

    // Weighted composite
    const totalScore = Math.round(
      placementScore * 0.4 +
        tenureScore * 0.2 +
        consentScore * 0.15 +
        verifiedScore * 0.15 +
        completenessScore * 0.1,
    );

    // Tier mapping based on total score
    let tier: 'UNVERIFIED' | 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM';
    if (!profile.isVerified) tier = 'UNVERIFIED';
    else if (totalScore >= 80) tier = 'PLATINUM';
    else if (totalScore >= 60) tier = 'GOLD';
    else if (totalScore >= 40) tier = 'SILVER';
    else tier = 'BRONZE';

    return {
      score: totalScore,
      tier,
      breakdown: {
        placements: {
          score: placementScore,
          weight: 40,
          hiredCount,
        },
        tenure: {
          score: tenureScore,
          weight: 20,
          months: Math.round(tenureMonths),
        },
        consentRate: {
          score: consentScore,
          weight: 15,
          rate: consentRate,
        },
        verified: {
          score: verifiedScore,
          weight: 15,
          isVerified: profile.isVerified,
        },
        profileCompleteness: {
          score: completenessScore,
          weight: 10,
          pct: completenessPct,
        },
      },
    };
  }

  /**
   * Submit a verification application.
   * One pending application per recruiter at a time.
   */
  async submitVerificationRequest(
    recruiterId: string,
    dto: CreateVerificationRequestDto,
  ) {
    const profile = await this.findById(recruiterId);

    if (profile.isVerified) {
      throw new ConflictException('Talent scout is already verified.');
    }

    const updated = await this.prisma.recruiterProfile.update({
      where: { id: profile.id },
      data: {
        portfolioUrl: dto.evidenceUrls?.[0] ?? profile.portfolioUrl,
        linkedinUrl: dto.linkedinUrl ?? profile.linkedinUrl,
        headline:
          profile.headline ||
          (dto.companyName ? `Talent Scout at ${dto.companyName.trim()}` : undefined),
        bio: profile.bio || dto.statement.trim(),
        verifiedAt: null,
        isVerified: false,
      },
    });

    return {
      ...updated,
      submittedVerification: {
        statement: dto.statement.trim(),
        companyName: dto.companyName?.trim() || null,
        certifications: dto.certifications ?? [],
        evidenceUrls: dto.evidenceUrls ?? [],
        submittedAt: new Date().toISOString(),
      },
    };
  }

  /**
   * Admin: Get all recruiters pending verification review.
   */
  async getVerificationQueue(limit = 20, offset = 0) {
    const take = Math.min(Math.max(limit, 1), 50);
    const skip = Math.max(offset, 0);

    const [recruiters, total] = await Promise.all([
      this.prisma.recruiterProfile.findMany({
        where: {
          isVerified: false,
          isActive: true,
        },
        take,
        skip,
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          name: true,
          email: true,
          headline: true,
          phone: true,
          bio: true,
          portfolioUrl: true,
          linkedinUrl: true,
          specializations: true,
          experienceYears: true,
          avatarUrl: true,
          resumeUrl: true,
          aiResumeEval: true,
          isVerified: true,
          createdAt: true,
          _count: {
            select: {
              referrals: true,
              participations: true,
              rewards: true,
            },
          },
        },
      }),
      this.prisma.recruiterProfile.count({
        where: { isVerified: false, isActive: true },
      }),
    ]);

    return {
      data: recruiters,
      meta: {
        total,
        page: Math.floor(skip / take) + 1,
        limit: take,
        totalPages: Math.ceil(total / take),
      },
    };
  }

  /**
   * Admin: Review a verification request (approve or reject).
   */
  async reviewVerification(
    recruiterId: string,
    decision: 'APPROVED' | 'REJECTED',
    adminNotes?: string,
  ) {
    const profile = await this.findById(recruiterId);

    if (decision === 'APPROVED') {
      return this.prisma.recruiterProfile.update({
        where: { id: recruiterId },
        data: {
          isVerified: true,
          verifiedAt: new Date(),
        },
      });
    }

    // REJECTED: keep isVerified false, record rejection in notes
    // (no structural change, the recruiter can re-apply later)
    return {
      ...profile,
      reviewDecision: 'REJECTED',
      adminNotes: adminNotes ?? 'Insufficient evidence provided.',
    };
  }

  /**
   * Get recruiter's public trust profile with score and verification status.
   */
  async getTrustProfile(
    recruiterId: string,
    options?: { includeResumeEval?: boolean },
  ) {
    const raw = await this.findById(recruiterId);
    recruiterId = raw.id;

    const profile = await this.prisma.recruiterProfile.findUnique({
      where: { id: recruiterId },
      select: {
        id: true,
        name: true,
        headline: true,
        avatarUrl: true,
        specializations: true,
        experienceYears: true,
        linkedinUrl: true,
        resumeUrl: true,
        aiResumeEval: true,
        isVerified: true,
        verifiedAt: true,
        createdAt: true,
        _count: {
          select: {
            referrals: true,
            participations: true,
            rewards: { where: { status: { in: ['PAID', 'APPROVED'] } } },
          },
        },
      },
    });

    if (!profile) throw new NotFoundException('Talent scout not found.');

    const trustScore = await this.computeTrustScore(recruiterId);

    const hiredCount = await this.prisma.referral.count({
      where: {
        recruiterId,
        status: { in: ['SELECTED', 'HIRED'] },
      },
    });

    const { resumeUrl, aiResumeEval, ...safeProfile } = profile;

    return {
      ...safeProfile,
      hasResume: Boolean(resumeUrl),
      ...(options?.includeResumeEval
        ? { aiResumeEval: aiResumeEval ?? null }
        : {}),
      trustScore: trustScore.score,
      trustTier: trustScore.tier,
      trustBreakdown: trustScore.breakdown,
      reputationTier: calculateReputationTier(hiredCount),
      hiredCount,
    };
  }
}

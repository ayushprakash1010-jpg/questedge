import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditLog, Prisma, RewardStatus, Role, SecurityEventType } from '@prisma/client';
import { randomUUID } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { SecurityService } from '../security/security.service';
import { EmailService, isDeliverableEmail } from '../email/email.service';
import {
  hasSupportAdminPrivilege,
  hasSupportStaffPrivilege,
} from '../../auth/support-role.util';
import {
  RaiseRewardDisputeDto,
  ResolveRewardDisputeDto,
  DisputeDecision,
} from './dto/reward-dispute.dto';
import {
  MANDATE_PUBLIC_EMPLOYER_SELECT,
  omitOrgId,
  resolvePublicEmployer,
  sanitizeMandateEmployer,
} from '../../common/organization-profile';
import { rupeesIn, totalsByCurrency } from '../../common/reward-totals';

/**
 * P2-03: Calculates referral reward amount based on mandate reward type (FIXED or PERCENTAGE).
 * If PERCENTAGE, computes (percentage / 100) * baseSalary.
 * Priority for baseSalary:
 * 1. Actual offered/hired CTC (if provided)
 * 2. Mandate compensation midpoint (if both min & max exist)
 * 3. Mandate compensation max or min
 * 4. Raw reward amount (fallback)
 */
export function calculateReferralReward(
  mandate: {
    referralRewardAmount?: any;
    referralRewardType?: string | null;
    compensationMin?: any;
    compensationMax?: any;
  },
  actualSalary?: number | null,
): number {
  const rawAmount = Number(mandate.referralRewardAmount) || 0;
  if (rawAmount <= 0) return 0;

  if (mandate.referralRewardType === 'PERCENTAGE') {
    const percentage = Math.min(100, Math.max(0, rawAmount));

    if (actualSalary && actualSalary > 0) {
      return Math.round((percentage / 100) * actualSalary);
    }

    const min = Number(mandate.compensationMin) || 0;
    const max = Number(mandate.compensationMax) || 0;
    let base = 0;
    if (min > 0 && max > 0) base = (min + max) / 2;
    else if (max > 0) base = max;
    else if (min > 0) base = min;

    if (base > 0) {
      return Math.round((percentage / 100) * base);
    }
  }

  return Math.round(rawAmount);
}

/**
 * What a hire on these terms would probably pay, before there is a salary to work from. A percentage
 * of a role with no salary range can't be turned into money yet, so it counts as nothing.
 */
export function estimatedReward(mandate: Parameters<typeof calculateReferralReward>[0]): number {
  const hasSalary = Number(mandate.compensationMin) > 0 || Number(mandate.compensationMax) > 0;
  if (mandate.referralRewardType === 'PERCENTAGE' && !hasSalary) return 0;
  return calculateReferralReward(mandate);
}

/** The bounty terms saved on a referral, from the role as it is now. Set on every new referral. */
export function agreedRewardTerms(mandate: {
  referralRewardAmount?: any;
  referralRewardType?: string | null;
  currency?: string | null;
}) {
  return {
    // Zero rather than null when there is no bounty: null means the referral is older than this
    agreedRewardAmount: Number(mandate.referralRewardAmount) || 0,
    agreedRewardType: mandate.referralRewardType ?? null,
    agreedCurrency: mandate.currency || 'INR',
  };
}

/**
 * The role with the bounty terms this referral was made on, so a later edit to the role can't
 * change what the scout was promised. Every payout calculation must go through this. Referrals
 * made before terms were saved use the role's current ones.
 */
export function withAgreedReward<
  M extends {
    referralRewardAmount?: any;
    referralRewardType?: string | null;
    currency?: string | null;
  },
>(
  referral: {
    agreedRewardAmount?: any;
    agreedRewardType?: string | null;
    agreedCurrency?: string | null;
  },
  mandate: M,
): M {
  if (referral.agreedRewardAmount === null || referral.agreedRewardAmount === undefined) {
    return mandate;
  }
  return {
    ...mandate,
    referralRewardAmount: referral.agreedRewardAmount,
    referralRewardType: referral.agreedRewardType,
    currency: referral.agreedCurrency || mandate.currency,
  };
}

/**
 * Reference for a payment recorded without a bank reference. Random, so two payments never share
 * one.
 */
export function createPaymentRef(): string {
  return `PAY-${randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`;
}

/** What a scout sees of an audit log: what happened and when, not which staff member did it. */
function scoutAuditLog(log: AuditLog) {
  const changes = log.changes as Record<string, any> | null;
  return {
    id: log.id,
    action: log.action,
    entityType: log.entityType,
    entityId: log.entityId,
    createdAt: log.createdAt,
    changes: { before: changes?.before, after: changes?.after },
  };
}

/**
 * Annual pay from the hired candidate's offer, for percentage rewards.
 * Returns null when the offer is in a different currency from the mandate, so a
 * percentage of one currency is never recorded as an amount in another.
 */
export function getHiredAnnualSalary(
  compensation:
    | { fixedAnnual?: any; variableAnnual?: any; currency?: string | null }
    | null
    | undefined,
  mandateCurrency?: string | null,
): number | null {
  if (!compensation?.fixedAnnual) return null;
  if (
    compensation.currency &&
    compensation.currency !== (mandateCurrency || 'INR')
  ) {
    return null;
  }
  return (
    Number(compensation.fixedAnnual) + Number(compensation.variableAnnual || 0)
  );
}

/** Days a hired candidate must stay before the scout's reward can be paid. */
export const REWARD_TENURE_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The first moment a joined candidate's reward can be paid, or null before joining is confirmed. */
export function getPayableFrom(joinedAt?: Date | null): Date | null {
  return joinedAt
    ? new Date(joinedAt.getTime() + REWARD_TENURE_DAYS * DAY_MS)
    : null;
}

/**
 * The payout gate. Returns why a reward can't be paid yet, or null when it can.
 * Every path that makes a reward payable or paid must check this.
 */
export function getPayoutBlocker(
  reward: { joinedAt?: Date | null; paidAt?: Date | null; rewardAmount?: any },
  now: Date = new Date(),
): string | null {
  // paidAt is never cleared, so this holds even if the status was reset later
  if (reward.paidAt) return 'This reward has already been paid.';
  if (!(Number(reward.rewardAmount) > 0)) {
    return 'This reward has no amount to pay.';
  }
  const payableFrom = getPayableFrom(reward.joinedAt);
  if (!payableFrom) {
    return 'The candidate has not been confirmed as joined yet. Confirm their joining date first.';
  }
  if (payableFrom > now) {
    const date = payableFrom.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
    return `This reward can be paid from ${date}, once the candidate completes ${REWARD_TENURE_DAYS} days in the role.`;
  }
  return null;
}

/**
 * Status changes include the expected status in their `where`, so two requests
 * can't both act on the same reward. The one that loses gets a 409.
 */
export function rejectStaleReward(err: any): never {
  if (err?.code === 'P2025') {
    throw new ConflictException(
      'This reward was just updated by someone else. Refresh and try again.',
    );
  }
  throw err;
}

@Injectable()
export class RewardsService {
  private async findRecruiter(auth0SubOrId: string) {
    if (!auth0SubOrId) return null;
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        auth0SubOrId,
      );
    let recruiter = await this.prisma.recruiterProfile.findFirst({
      where: isUuid
        ? { OR: [{ id: auth0SubOrId }, { auth0Sub: auth0SubOrId }] }
        : { auth0Sub: auth0SubOrId },
    });

    const demoSub = process.env.DEMO_AUTH0_SUB?.trim();
    if (!recruiter && demoSub && auth0SubOrId === demoSub) {
      recruiter = await this.prisma.recruiterProfile.findFirst({
        where: { isDemoAccount: true },
      });
    }

    return recruiter;
  }

  constructor(
    private prisma: PrismaService,
    @Optional() private auditService?: AuditService,
    @Optional() private securityService?: SecurityService,
    @Optional() private emailService?: EmailService,
  ) {}

  private notifyEmail(
    to: string | null | undefined,
    title: string,
    body: string,
    actionUrl?: string,
  ) {
    if (!this.emailService?.sendNotificationEmail || !isDeliverableEmail(to)) {
      return;
    }
    Promise.resolve(
      this.emailService.sendNotificationEmail(to, title, body, actionUrl),
    ).catch(() => null);
  }

  private async notifyOrgAdminsEmail(
    orgId: string,
    title: string,
    body: string,
    actionUrl: string,
    excludeEmails: string[] = [],
  ) {
    if (!this.emailService?.sendNotificationEmail || !this.prisma.user?.findMany) {
      return;
    }
    const excluded = new Set(excludeEmails.map((e) => e.toLowerCase().trim()));
    const admins = await this.prisma.user
      .findMany({
        where: { orgId, isActive: true, role: { in: ['ADMIN', 'HR'] } },
        select: { email: true },
        take: 5,
      })
      .catch(() => []);
    for (const admin of admins || []) {
      const email = admin?.email?.trim();
      if (!isDeliverableEmail(email) || excluded.has(email.toLowerCase())) {
        continue;
      }
      this.notifyEmail(email, title, body, actionUrl);
    }
  }


  /**
   * Called when an application is moved to SELECTED / Hired.
   * If there is a referral, it triggers reward eligibility.
   */
  async triggerRewardEligibility(
    referralId: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const tx = db as Prisma.TransactionClient;
    const referral: any = await tx.referral.findUnique({
      where: { id: referralId },
      include: {
        mandate: true,
        candidateProfile: {
          include: {
            applications: {
              // Only this referral's offer: the candidate may have others elsewhere
              where: { status: 'SELECTED', referralId },
              include: { offer: { include: { compensation: true } } },
              take: 1,
            },
          },
        },
      },
    });

    if (!referral) return null;

    const terms = withAgreedReward(referral, referral.mandate);

    // Check if an actual hired compensation exists on an associated offer
    const actualSalary = getHiredAnnualSalary(
      referral.candidateProfile?.applications?.[0]?.offer?.compensation,
      terms.currency,
    );

    const calculatedReward = calculateReferralReward(terms, actualSalary);

    const existing = await tx.rewardTracking.findUnique({
      where: { referralId },
    });

    if (existing) {
      if (existing.status === 'POTENTIAL') {
        // The status is checked in the write, so a reward changed in the meantime is left alone
        await tx.rewardTracking.updateMany({
          where: { id: existing.id, status: RewardStatus.POTENTIAL },
          data: {
            status: RewardStatus.PENDING_APPROVAL,
            rewardAmount: calculatedReward,
            eligibleAt: new Date(),
            hiredAt: new Date(),
          },
        });
        return tx.rewardTracking.findUnique({ where: { id: existing.id } });
      }
      return existing; // Already triggered
    }

    // Create the reward tracking record as PENDING_APPROVAL
    return tx.rewardTracking.create({
      data: {
        referralId: referral.id,
        mandateId: referral.mandateId,
        recruiterId: referral.recruiterId,
        orgId: referral.mandate.orgId,
        status: RewardStatus.PENDING_APPROVAL,
        rewardAmount: calculatedReward,
        currency: terms.currency || 'INR',
        eligibleAt: new Date(),
        hiredAt: new Date(),
      },
    });
  }

  /**
   * Company Dashboard: Get all rewards for their mandates
   */
  async getCompanyRewards(orgId: string, limit = 200, offset = 0) {
    const take = Math.min(Math.max(limit || 200, 1), 500);
    const skip = Math.max(offset || 0, 0);
    const rewards = await this.prisma.rewardTracking.findMany({
      where: { orgId },
      take,
      skip,
      include: {
        recruiter: { select: { name: true, email: true } },
        referral: {
          select: {
            candidateProfile: { select: { name: true, email: true } },
            mandate: { select: { title: true } },
          },
        },
      },
      orderBy: { eligibleAt: 'desc' },
    });
    return rewards.map((reward) => ({
      ...reward,
      payableFrom: getPayableFrom(reward.joinedAt),
      tenureDays: REWARD_TENURE_DAYS,
    }));
  }

  /**
   * Recruiter Dashboard: Get earnings and potentials
   */
  async getRecruiterRewards(auth0Sub: string, limit = 50, offset = 0) {
    const take = Math.min(Math.max(limit || 50, 1), 100);
    const skip = Math.max(offset || 0, 0);
    const recruiter = await this.findRecruiter(auth0Sub);
    if (!recruiter) throw new NotFoundException('Talent scout not found');

    const rewards = await this.prisma.rewardTracking.findMany({
      where: { recruiterId: recruiter.id },
      take,
      skip,
      include: {
        referral: {
          select: {
            candidateProfile: { select: { name: true } },
            mandate: {
              select: {
                orgId: true,
                title: true,
                ...MANDATE_PUBLIC_EMPLOYER_SELECT,
              },
            },
          },
        },
      },
      orderBy: { eligibleAt: 'desc' },
    });

    // Pipeline potential: what the referrals still in progress would pay if they were hired
    const pipeline = await this.prisma.referral.findMany({
      where: {
        recruiterId: recruiter.id,
        status: { notIn: ['REJECTED', 'WITHDRAWN', 'CANDIDATE_DECLINED'] },
        reward: null, // No reward generated yet
      },
      select: {
        agreedRewardAmount: true,
        agreedRewardType: true,
        agreedCurrency: true,
        mandate: {
          select: {
            referralRewardAmount: true,
            referralRewardType: true,
            currency: true,
            compensationMin: true,
            compensationMax: true,
          },
        },
      },
    });
    const pipelineByCurrency = totalsByCurrency(
      pipeline
        .filter((referral) => referral.mandate)
        .map((referral) => {
          const terms = withAgreedReward(referral, referral.mandate);
          return { amount: estimatedReward(terms), currency: terms.currency };
        }),
    );

    return {
      rewards: rewards.map((r: any) =>
        r?.referral?.mandate
          ? {
              ...omitOrgId(r),
              referral: {
                ...r.referral,
                mandate: sanitizeMandateEmployer(r.referral.mandate),
              },
            }
          : omitOrgId(r),
      ),
      // Rupees only. Every currency is in the list below
      pipelinePotential: rupeesIn(pipelineByCurrency),
      pipelineByCurrency,
    };
  }

  /**
   * Record the day a hired candidate actually started. The payout clock runs
   * from this date, so nothing is payable until someone has confirmed it.
   * The company sets it once; after that only a support admin can correct it.
   */
  async confirmJoining(
    rewardId: string,
    actor: {
      userId: string;
      orgId?: string;
      role?: string;
      supportRole?: string;
    },
    joinedAtInput: string,
  ) {
    const reward = await this.prisma.rewardTracking.findUnique({
      where: { id: rewardId },
      include: { referral: { select: { createdAt: true } } },
    });
    if (!reward) throw new NotFoundException('Reward not found');

    const isSupportAdmin = hasSupportAdminPrivilege(actor);
    const isOwnCompany =
      (actor.role === Role.ADMIN || actor.role === Role.HR) &&
      !!actor.orgId &&
      actor.orgId === reward.orgId;
    if (!isSupportAdmin && !isOwnCompany) {
      throw new ForbiddenException(
        "Only the hiring company's ADMIN or HR, or a Support Admin, can confirm joining.",
      );
    }

    const openStatuses: RewardStatus[] = [
      RewardStatus.PENDING_APPROVAL,
      RewardStatus.ELIGIBLE,
      RewardStatus.APPROVED,
      RewardStatus.DISPUTED,
    ];
    if (!openStatuses.includes(reward.status)) {
      throw new BadRequestException(
        `Joining can't be confirmed on a ${reward.status} reward.`,
      );
    }

    const joinedAt = new Date(joinedAtInput);
    if (Number.isNaN(joinedAt.getTime())) {
      throw new BadRequestException('The joining date is not valid.');
    }
    // One day of slack, because India's date runs ahead of UTC for part of the day
    if (joinedAt.getTime() > Date.now() + DAY_MS) {
      throw new BadRequestException("The joining date can't be in the future.");
    }
    const referredOn = new Date(reward.referral.createdAt);
    referredOn.setUTCHours(0, 0, 0, 0);
    if (joinedAt < referredOn) {
      throw new BadRequestException(
        "The joining date can't be before the candidate was referred.",
      );
    }

    if (reward.joinedAt?.getTime() === joinedAt.getTime()) return reward;
    if (reward.joinedAt && !isSupportAdmin) {
      throw new ConflictException(
        'Joining is already confirmed. Contact support to correct the date.',
      );
    }

    const updated = await this.prisma.rewardTracking
      .update({
        where: {
          id: rewardId,
          status: reward.status,
          joinedAt: reward.joinedAt,
        },
        data: { joinedAt },
      })
      .catch(rejectStaleReward);

    await this.auditService?.logSafe({
      orgId: reward.orgId,
      userId: actor.userId,
      action: 'REWARD_JOINING_CONFIRMED',
      entityType: 'REWARD_TRACKING',
      entityId: reward.id,
      changes: {
        before: { joinedAt: reward.joinedAt },
        after: { joinedAt },
      },
    });

    return updated;
  }

  /**
   * Company action to approve the payout
   */
  async approveReward(orgId: string, rewardId: string, approverId: string) {
    if (!approverId) throw new ForbiddenException('An approver is required');
    const reward = await this.prisma.rewardTracking.findUnique({
      where: { id: rewardId },
      include: {
        recruiter: { select: { name: true, email: true } },
        referral: { select: { mandate: { select: { title: true } } } },
      },
    });

    if (!reward) throw new NotFoundException('Reward not found');
    if (reward.orgId !== orgId) throw new BadRequestException('Unauthorized');
    if (
      reward.status !== RewardStatus.PENDING_APPROVAL &&
      reward.status !== RewardStatus.ELIGIBLE
    ) {
      throw new BadRequestException('Reward is not pending approval');
    }
    const blocker = getPayoutBlocker(reward);
    if (blocker) throw new BadRequestException(blocker);

    const updated = await this.prisma.rewardTracking
      .update({
        where: { id: rewardId, status: reward.status },
        data: {
          status: RewardStatus.APPROVED,
          approvedAt: new Date(),
          approvedById: approverId,
        },
      })
      .catch(rejectStaleReward);

    await this.auditService?.logSafe({
      orgId: reward.orgId,
      userId: approverId,
      action: 'REWARD_APPROVED',
      entityType: 'REWARD_TRACKING',
      entityId: reward.id,
      changes: {
        before: { status: reward.status },
        after: {
          status: RewardStatus.APPROVED,
          amount: Number(reward.rewardAmount),
          currency: reward.currency,
        },
      },
    });

    const mandateTitle = reward.referral?.mandate?.title || 'your referred role';
    const amountText = `${reward.currency || 'INR'} ${Number(reward.rewardAmount || 0).toLocaleString('en-IN')}`;
    this.notifyEmail(
      reward.recruiter?.email,
      `Referral Reward Approved: ${amountText}`,
      `Hi ${reward.recruiter?.name || 'there'}, your referral reward of ${amountText} for ${mandateTitle} has been approved for payout.`,
      '/recruiter/dashboard',
    );

    return updated;
  }

  async fixMissingRewards() {
    const hiredReferrals = await this.prisma.referral.findMany({
      where: { status: 'HIRED' },
      include: { mandate: true },
    });

    let fixedCount = 0;
    for (const ref of hiredReferrals) {
      const existing = await this.prisma.rewardTracking.findUnique({
        where: { referralId: ref.id },
      });

      if (!existing) {
        const terms = withAgreedReward(ref, ref.mandate);
        await this.prisma.rewardTracking.create({
          data: {
            referralId: ref.id,
            recruiterId: ref.recruiterId,
            mandateId: ref.mandateId,
            orgId: ref.mandate.orgId,
            rewardAmount: calculateReferralReward(terms),
            currency: terms.currency || 'INR',
            status: 'PENDING_APPROVAL',
            hiredAt: ref.updatedAt,
            eligibleAt: ref.updatedAt,
          },
        });
        fixedCount++;
      }
    }
    return { success: true, fixedCount };
  }

  async withdrawReward(auth0Sub: string, rewardId: string) {
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.ENABLE_SIMULATED_PAYOUTS !== 'true'
    ) {
      throw new BadRequestException(
        'Self-serve payout withdrawals are disabled in production while automated payment rails are offline. Approved rewards are settled manually by QuestEdge Finance.',
      );
    }

    const recruiter = await this.findRecruiter(auth0Sub);
    if (!recruiter) throw new NotFoundException('Talent scout not found');

    const reward = await this.prisma.rewardTracking.findUnique({
      where: { id: rewardId },
      include: {
        referral: { select: { mandate: { select: { title: true } } } },
      },
    });

    if (!reward) throw new NotFoundException('Reward not found');
    if (reward.recruiterId !== recruiter.id)
      throw new BadRequestException('Unauthorized');
    // Idempotent: if already paid, return existing record without error
    if (reward.status === RewardStatus.PAID) {
      return omitOrgId(reward);
    }
    if (reward.status !== RewardStatus.APPROVED) {
      throw new BadRequestException(
        `Reward is not available for withdrawal (current status: ${reward.status})`,
      );
    }
    const blocker = getPayoutBlocker(reward);
    if (blocker) throw new BadRequestException(blocker);

    const paymentRef = createPaymentRef();
    const updated = await this.prisma.rewardTracking
      .update({
        where: { id: rewardId, status: RewardStatus.APPROVED },
        data: {
          status: RewardStatus.PAID,
          paidAt: new Date(),
          paymentRef,
        },
      })
      .catch(rejectStaleReward);

    const mandateTitle = reward.referral?.mandate?.title || 'your referred role';
    const amountText = `${reward.currency || 'INR'} ${Number(reward.rewardAmount || 0).toLocaleString('en-IN')}`;
    this.notifyEmail(
      recruiter.email,
      `Referral Reward Paid: ${amountText}`,
      `Hi ${recruiter.name || 'there'}, your payout of ${amountText} for ${mandateTitle} has been processed (Ref: ${paymentRef}).`,
      '/recruiter/dashboard',
    );

    return omitOrgId(updated);
  }

  // ── P4-05: Reward Disputes & Immutable Audit Trail ──────────────

  /**
   * Raise a dispute on a reward (by Company or Recruiter).
   * Transitions status to DISPUTED and appends cryptographic SHA-256 block to audit log.
   */
  async raiseDispute(
    rewardId: string,
    actor: {
      userId?: string;
      orgId?: string;
      auth0Sub?: string;
      userType?: string;
    },
    dto: RaiseRewardDisputeDto,
  ) {
    const reward = await this.prisma.rewardTracking.findUnique({
      where: { id: rewardId },
      include: {
        recruiter: {
          select: { id: true, name: true, email: true, auth0Sub: true },
        },
        referral: {
          select: {
            mandate: { select: { title: true } },
          },
        },
      },
    });

    if (!reward) throw new NotFoundException('Reward not found');

    if (reward.status === RewardStatus.DISPUTED) {
      throw new ConflictException('This reward is already under dispute.');
    }

    if (reward.status === RewardStatus.CANCELLED) {
      throw new BadRequestException('Cannot dispute an already cancelled reward.');
    }

    // Ownership check (strictly scoped by caller persona)
    const isCompanyActor =
      actor.userType === 'COMPANY_ADMIN' || actor.userType === 'COMPANY_USER';
    const isRecruiterActor = actor.userType === 'RECRUITER';

    if (isCompanyActor) {
      if (!actor.orgId || reward.orgId !== actor.orgId) {
        throw new BadRequestException(
          'Unauthorized: Reward belongs to a different organisation.',
        );
      }
    } else if (isRecruiterActor) {
      const ownsById = actor.userId && reward.recruiterId === actor.userId;
      const ownsBySub =
        actor.auth0Sub && reward.recruiter?.auth0Sub === actor.auth0Sub;
      if (!ownsById && !ownsBySub) {
        throw new BadRequestException(
          'Unauthorized: Reward belongs to a different talent scout.',
        );
      }
    } else {
      if (actor.orgId && reward.orgId !== actor.orgId) {
        throw new BadRequestException(
          'Unauthorized: Reward belongs to a different organisation.',
        );
      }
      if (actor.auth0Sub && reward.recruiter?.auth0Sub !== actor.auth0Sub) {
        throw new BadRequestException(
          'Unauthorized: Reward belongs to a different talent scout.',
        );
      }
    }

    // Parse previous notes to append dispute metadata
    let existingMeta: any = {};
    try {
      if (reward.notes && reward.notes.startsWith('{')) {
        existingMeta = JSON.parse(reward.notes);
      } else if (reward.notes) {
        existingMeta = { legacyNotes: reward.notes };
      }
    } catch {
      existingMeta = { rawNotes: reward.notes };
    }

    const disputeRecord = {
      id: randomUUID(),
      reason: dto.reason,
      details: dto.details,
      evidenceUrls: dto.evidenceUrls ?? [],
      raisedBy: actor.userType || 'UNKNOWN',
      raisedById: actor.userId || actor.auth0Sub || 'UNKNOWN',
      raisedAt: new Date().toISOString(),
      priorStatus: reward.status,
      status: 'OPEN',
    };

    existingMeta.dispute = disputeRecord;
    existingMeta.history = existingMeta.history || [];
    existingMeta.history.push({
      action: 'DISPUTE_RAISED',
      timestamp: new Date().toISOString(),
      actorId: actor.userId || actor.auth0Sub,
      reason: dto.reason,
    });

    const updated = await this.prisma.rewardTracking
      .update({
        where: { id: rewardId, status: reward.status },
        data: {
          status: RewardStatus.DISPUTED,
          notes: JSON.stringify(existingMeta),
        },
        include: {
          recruiter: { select: { name: true, email: true } },
          referral: {
            select: {
              candidateProfile: { select: { name: true, email: true } },
              mandate: { select: { title: true } },
            },
          },
        },
      })
      .catch(rejectStaleReward);

    // 1. Audit log (AuditLog.userId references users.id, so only record Company User IDs here)
    if (this.auditService && actor.userId && actor.userType !== 'RECRUITER') {
      try {
        await this.auditService.log({
          orgId: reward.orgId,
          userId: actor.userId,
          action: 'REWARD_DISPUTED',
          entityType: 'REWARD_TRACKING',
          entityId: reward.id,
          changes: {
            before: { status: reward.status },
            after: { status: RewardStatus.DISPUTED },
            reason: dto.reason,
            details: dto.details,
          },
        });
      } catch (e) {
        // Continue if audit logging fails
      }
    }

    // 2. Cryptographic Immutable Log (SOC 2 SC-12 SHA-256 hash chaining)
    if (this.securityService) {
      try {
        await this.securityService.append({
          orgId: reward.orgId,
          eventType: SecurityEventType.CONFIG_CHANGED,
          userId: actor.userId,
          payload: {
            action: 'REWARD_DISPUTE_RAISED',
            rewardId: reward.id,
            mandateTitle: reward.referral?.mandate?.title,
            recruiterId: reward.recruiterId,
            reason: dto.reason,
            amount: Number(reward.rewardAmount),
            currency: reward.currency,
            disputeId: disputeRecord.id,
          },
        });
      } catch (e) {
        // Continue if security logging fails
      }
    }

    const mandateTitle = reward.referral?.mandate?.title || 'a referred role';
    const disputeTitle = `Reward Dispute Raised: ${mandateTitle}`;
    const disputeBody = `A dispute was raised on a ${reward.currency || 'INR'} ${Number(reward.rewardAmount || 0).toLocaleString('en-IN')} referral reward for ${mandateTitle}. Reason: ${dto.reason}.`;
    if (isCompanyActor) {
      this.notifyEmail(
        reward.recruiter?.email,
        disputeTitle,
        disputeBody,
        '/recruiter/dashboard',
      );
    } else if (isRecruiterActor) {
      void this.notifyOrgAdminsEmail(
        reward.orgId,
        disputeTitle,
        disputeBody,
        '/mandates/rewards',
      ).catch(() => null);
    } else {
      this.notifyEmail(
        reward.recruiter?.email,
        disputeTitle,
        disputeBody,
        '/recruiter/dashboard',
      );
      void this.notifyOrgAdminsEmail(
        reward.orgId,
        disputeTitle,
        disputeBody,
        '/mandates/rewards',
      ).catch(() => null);
    }

    const supportEmails = (process.env.SUPPORT_ADMIN_EMAILS || '')
      .split(',')
      .map((e) => e.trim())
      .filter(Boolean);
    for (const supportEmail of supportEmails) {
      this.notifyEmail(
        supportEmail,
        `[Support] ${disputeTitle}`,
        disputeBody,
        '/admin/reports',
      );
    }

    return {
      ...(isRecruiterActor ? omitOrgId(updated) : updated),
      dispute: disputeRecord,
    };
  }

  /**
   * Resolve a disputed reward (Admin/Mediator decision).
   * Decisions:
   * - UPHELD: Reward cancelled / clawed back.
   * - REJECTED: Dispute dismissed, reward restored to APPROVED for payout.
   * - SETTLED: Revised mutual agreed reward amount, set to APPROVED.
   * A reward that can't be paid yet goes to ELIGIBLE instead of APPROVED, and
   * one that was already paid goes back to PAID so it is never paid twice.
   */
  async resolveDispute(
    rewardId: string,
    actor: { userId: string; orgId?: string; role?: string; supportRole?: string },
    dto: ResolveRewardDisputeDto,
  ) {
    if (!hasSupportAdminPrivilege(actor)) {
      throw new ForbiddenException(
        'Only Platform Support Admins can mediate and resolve reward disputes.',
      );
    }

    const reward = await this.prisma.rewardTracking.findUnique({
      where: { id: rewardId },
      include: {
        recruiter: { select: { id: true, name: true, email: true } },
        referral: {
          select: {
            status: true,
            mandate: { select: { title: true } },
          },
        },
      },
    });

    if (!reward) throw new NotFoundException('Reward not found');
    if (reward.status !== RewardStatus.DISPUTED) {
      throw new BadRequestException(
        'Reward is not currently in dispute status.',
      );
    }

    let existingMeta: any = {};
    try {
      if (reward.notes && reward.notes.startsWith('{')) {
        existingMeta = JSON.parse(reward.notes);
      }
    } catch {
      existingMeta = {};
    }

    let newStatus: RewardStatus;
    let newAmount: any = reward.rewardAmount;

    // Disputed before any hire, and there still isn't one
    const isNotHired =
      existingMeta.dispute?.priorStatus === RewardStatus.POTENTIAL &&
      !['SELECTED', 'HIRED'].includes(reward.referral?.status);

    if (dto.decision === DisputeDecision.UPHELD) {
      newStatus = RewardStatus.CANCELLED;
    } else {
      if (dto.decision === DisputeDecision.SETTLED) {
        if (reward.paidAt || isNotHired) {
          throw new BadRequestException(
            `This reward ${reward.paidAt ? 'was already paid' : 'has no confirmed hire yet'}, so its amount can't be changed. Uphold or reject the dispute instead.`,
          );
        }
        if (!(Number(dto.settlementAmount) > 0)) {
          throw new BadRequestException(
            'Enter a settlement amount above zero. To pay nothing, uphold the dispute instead.',
          );
        }
        newAmount = dto.settlementAmount;
      }

      if (reward.paidAt) {
        newStatus = RewardStatus.PAID;
      } else if (isNotHired) {
        newStatus = RewardStatus.POTENTIAL;
      } else if (getPayoutBlocker({ ...reward, rewardAmount: newAmount })) {
        // Not PENDING_APPROVAL: hire updates recalculate that amount, which
        // would silently undo a settlement
        newStatus = RewardStatus.ELIGIBLE;
      } else {
        newStatus = RewardStatus.APPROVED;
      }
    }

    const resolutionRecord = {
      decision: dto.decision,
      resolutionNotes: dto.resolutionNotes,
      settlementAmount: dto.settlementAmount,
      resolvedBy: actor.userId,
      resolvedAt: new Date().toISOString(),
    };

    if (existingMeta.dispute) {
      existingMeta.dispute.status = 'RESOLVED';
      existingMeta.dispute.resolution = resolutionRecord;
    }
    existingMeta.history = existingMeta.history || [];
    existingMeta.history.push({
      action: 'DISPUTE_RESOLVED',
      decision: dto.decision,
      actorId: actor.userId,
      timestamp: new Date().toISOString(),
    });

    const updated = await this.prisma.rewardTracking
      .update({
        where: { id: rewardId, status: RewardStatus.DISPUTED },
        data: {
          status: newStatus,
          rewardAmount: newAmount,
          notes: JSON.stringify(existingMeta),
          ...(newStatus === RewardStatus.APPROVED
            ? { approvedAt: new Date(), approvedById: actor.userId }
            : {}),
        },
        include: {
          recruiter: { select: { name: true, email: true } },
          referral: {
            select: {
              candidateProfile: { select: { name: true, email: true } },
              mandate: { select: { title: true } },
            },
          },
        },
      })
      .catch(rejectStaleReward);

    // 1. Audit log
    if (this.auditService) {
      try {
        await this.auditService.log({
          orgId: reward.orgId,
          userId: actor.userId,
          action: 'REWARD_DISPUTE_RESOLVED',
          entityType: 'REWARD_TRACKING',
          entityId: reward.id,
          changes: {
            before: {
              status: reward.status,
              amount: Number(reward.rewardAmount),
            },
            after: { status: newStatus, amount: Number(newAmount) },
            decision: dto.decision,
            notes: dto.resolutionNotes,
          },
        });
      } catch (e) {}
    }

    // 2. Cryptographic immutable log
    if (this.securityService) {
      try {
        await this.securityService.append({
          orgId: reward.orgId,
          eventType: SecurityEventType.CONFIG_CHANGED,
          userId: actor.userId,
          payload: {
            action: 'REWARD_DISPUTE_RESOLVED',
            rewardId: reward.id,
            decision: dto.decision,
            settlementAmount: dto.settlementAmount,
            finalStatus: newStatus,
            resolverId: actor.userId,
          },
        });
      } catch (e) {}
    }

    const resolvedTitle = reward.referral?.mandate?.title || 'a referred role';
    const resolvedAmount = `${reward.currency || 'INR'} ${Number(newAmount || 0).toLocaleString('en-IN')}`;
    const resolvedBody = `The dispute for ${resolvedTitle} has been resolved (${dto.decision}). Final status: ${newStatus} (${resolvedAmount}).${dto.resolutionNotes ? ` Notes: ${dto.resolutionNotes}` : ''}`;
    this.notifyEmail(
      reward.recruiter?.email,
      `Reward Dispute Resolved: ${resolvedTitle}`,
      resolvedBody,
      '/recruiter/dashboard',
    );
    void this.notifyOrgAdminsEmail(
      reward.orgId,
      `Reward Dispute Resolved: ${resolvedTitle}`,
      resolvedBody,
      '/mandates/rewards',
      reward.recruiter?.email ? [reward.recruiter.email] : [],
    ).catch(() => null);

    return {
      ...updated,
      disputeResolution: resolutionRecord,
    };
  }

  /**
   * Get complete cryptographic and transactional audit trail for a reward.
   * Verifies tamper-evidence SHA-256 hash integrity.
   */
  async getRewardAuditTrail(
    rewardId: string,
    actor?: {
      userId?: string;
      orgId?: string;
      role?: string;
      supportRole?: string;
      userType?: string;
    },
  ) {
    const reward = await this.prisma.rewardTracking.findUnique({
      where: { id: rewardId },
      include: {
        recruiter: { select: { id: true, name: true, email: true } },
        referral: {
          select: {
            candidateProfile: { select: { name: true, email: true } },
            mandate: {
              select: {
                orgId: true,
                title: true,
                ...MANDATE_PUBLIC_EMPLOYER_SELECT,
              },
            },
          },
        },
      },
    });
    if (!reward) throw new NotFoundException('Reward not found');

    if (actor) {
      const isPlatformSupport =
        actor.userType === 'PLATFORM_ADMIN' || hasSupportStaffPrivilege(actor);
      const isCompanyActor =
        actor.userType === 'COMPANY_ADMIN' ||
        actor.userType === 'COMPANY_USER';
      const isRecruiterActor = actor.userType === 'RECRUITER';

      if (!isPlatformSupport) {
        if (isRecruiterActor) {
          if (!actor.userId || reward.recruiterId !== actor.userId) {
            throw new ForbiddenException(
              'Unauthorized to access this reward audit trail',
            );
          }
        } else if (isCompanyActor || actor.orgId) {
          if (!actor.orgId || reward.orgId !== actor.orgId) {
            throw new ForbiddenException(
              'Unauthorized to access this reward audit trail',
            );
          }
        } else {
          throw new ForbiddenException(
            'Unauthorized to access this reward audit trail',
          );
        }
      }
    }

    const [auditLogs, securityLogs] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { entityId: rewardId },
        orderBy: { createdAt: 'asc' },
        include: {
          user: { select: { id: true, name: true, email: true, role: true } },
        },
      }),
      this.prisma.securityLog.findMany({
        where: { orgId: reward.orgId },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const relevantSecurity = securityLogs.filter((log) => {
      const p = log.payload as any;
      return p?.rewardId === rewardId || p?.entityId === rewardId;
    });

    let chainStatus = { ok: true, brokenAtIndex: -1, total: 0 };
    if (this.securityService) {
      chainStatus = await this.securityService.verifyChain(reward.orgId);
    }

    let parsedNotes: any = null;
    try {
      if (reward.notes && reward.notes.startsWith('{')) {
        parsedNotes = JSON.parse(reward.notes);
      }
    } catch {}

    const isScout = actor?.userType === 'RECRUITER';
    return {
      rewardId: reward.id,
      rewardAmount: reward.rewardAmount,
      currency: reward.currency,
      status: reward.status,
      ...(isScout ? {} : { orgId: reward.orgId }),
      orgName: isScout
        ? resolvePublicEmployer(reward.referral?.mandate as any)?.name ||
          reward.referral?.mandate?.organization?.name
        : reward.referral?.mandate?.organization?.name,
      recruiterName: reward.recruiter?.name,
      recruiterEmail: reward.recruiter?.email,
      candidateName: reward.referral?.candidateProfile?.name,
      candidateEmail: reward.referral?.candidateProfile?.email,
      dispute: parsedNotes?.dispute ?? null,
      history: parsedNotes?.history ?? [],

      auditLogs: isScout ? auditLogs.map(scoutAuditLog) : auditLogs,
      securityChain: {
        isTamperEvident: true,
        chainIntact: chainStatus.ok,
        totalOrgBlocksVerified: chainStatus.total,
        entries: relevantSecurity.map((s) => ({
          id: s.id,
          eventType: s.eventType,
          hash: s.hash,
          prevHash: s.prevHash,
          createdAt: s.createdAt,
          payload: s.payload,
        })),
      },
    };
  }

  /**
   * List disputed rewards with full dispute metadata.
   */
  async getDisputes(opts: {
    orgId?: string;
    recruiterId?: string;
    limit?: number;
    offset?: number;
  }) {
    const { orgId, recruiterId, limit = 20, offset = 0 } = opts;
    const take = Math.min(Math.max(limit, 1), 50);
    const skip = Math.max(offset, 0);

    const where: any = { status: RewardStatus.DISPUTED };
    if (orgId) where.orgId = orgId;
    if (recruiterId) where.recruiterId = recruiterId;

    const [rewards, total] = await Promise.all([
      this.prisma.rewardTracking.findMany({
        where,
        take,
        skip,
        orderBy: { updatedAt: 'desc' },
        include: {
          recruiter: { select: { id: true, name: true, email: true } },
          referral: {
            select: {
              candidateProfile: {
                select: { id: true, name: true, email: true },
              },
              mandate: {
                select: {
                  id: true,
                  orgId: true,
                  title: true,
                  ...MANDATE_PUBLIC_EMPLOYER_SELECT,
                },
              },
            },
          },
        },
      }),
      this.prisma.rewardTracking.count({ where }),
    ]);

    const formatted = rewards.map((r) => {
      let disputeData: any = null;
      try {
        if (r.notes && r.notes.startsWith('{')) {
          const parsed = JSON.parse(r.notes);
          disputeData = parsed.dispute ?? null;
        }
      } catch {}

      return {
        id: r.id,
        rewardAmount: r.rewardAmount,
        currency: r.currency,
        status: r.status,
        hiredAt: r.hiredAt,
        eligibleAt: r.eligibleAt,
        approvedAt: r.approvedAt,
        updatedAt: r.updatedAt,
        recruiter: r.recruiter,
        candidate: r.referral?.candidateProfile,
        mandate:
          recruiterId && r.referral?.mandate
            ? sanitizeMandateEmployer(r.referral.mandate as any)
            : r.referral?.mandate,
        dispute: disputeData,
      };
    });

    return {
      data: formatted,
      meta: {
        total,
        page: Math.floor(skip / take) + 1,
        limit: take,
        totalPages: Math.ceil(total / take),
      },
    };
  }
}


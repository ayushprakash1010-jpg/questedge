import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MandateStatus, RewardStatus } from '@prisma/client';
import { Auth0ManagementService } from '../../auth/auth0-management.service';
import { syncAuth0ActivationState } from '../../auth/auth0-activation.util';
import {
  getPayableFrom,
  getPayoutBlocker,
  rejectStaleReward,
  REWARD_TENURE_DAYS,
} from '../rewards/rewards.service';

@Injectable()
export class PlatformMarketplaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional() private readonly auth0Management?: Auth0ManagementService,
  ) {}

  // ── Mandates ────────────────────────────────────────────────────

  async listMandates(opts: {
    page?: number;
    limit?: number;
    status?: MandateStatus;
    orgId?: string;
    search?: string;
  }) {
    const { page = 1, limit = 20, status, orgId, search } = opts;
    const where: any = {};
    if (status) where.status = status;
    if (orgId) where.orgId = orgId;
    if (search) where.title = { contains: search, mode: 'insensitive' };

    const [mandates, total] = await this.prisma.$transaction([
      this.prisma.mandate.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          organization: { select: { id: true, name: true } },
          _count: {
            select: {
              participations: true,
              referrals: true,
              applications: true,
            },
          },
        },
      }),
      this.prisma.mandate.count({ where }),
    ]);

    return {
      data: mandates.map((m) => ({
        id: m.id,
        title: m.title,
        orgId: m.orgId,
        orgName: m.organization.name,
        status: m.status,
        participationType: m.participationType,
        referralRewardAmount: m.referralRewardAmount,
        referralRewardType: m.referralRewardType,
        currency: m.currency,
        numberOfOpenings: m.numberOfOpenings,
        location: m.location,
        workModel: m.workModel,
        participationCount: m._count.participations,
        referralCount: m._count.referrals,
        applicationCount: m._count.applications,
        publishedAt: m.publishedAt,
        createdAt: m.createdAt,
      })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async getMandateDetail(mandateId: string) {
    return this.prisma.mandate.findUniqueOrThrow({
      where: { id: mandateId },
      include: {
        organization: { select: { id: true, name: true, industry: true } },
        participations: {
          include: {
            recruiter: {
              select: { id: true, name: true, email: true, isVerified: true },
            },
          },
        },
        _count: { select: { referrals: true, applications: true } },
      },
    });
  }

  // ── Recruiters ──────────────────────────────────────────────────

  async listRecruiters(opts: {
    page?: number;
    limit?: number;
    isVerified?: boolean;
    isActive?: boolean;
    search?: string;
  }) {
    const { page = 1, limit = 20, isVerified, isActive, search } = opts;
    const where: any = {};
    if (isVerified !== undefined) where.isVerified = isVerified;
    if (isActive !== undefined) where.isActive = isActive;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [recruiters, total] = await this.prisma.$transaction([
      this.prisma.recruiterProfile.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: {
            select: { referrals: true, rewards: true, participations: true },
          },
        },
      }),
      this.prisma.recruiterProfile.count({ where }),
    ]);

    return {
      data: recruiters.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        headline: r.headline,
        specializations: r.specializations,
        experienceYears: r.experienceYears,
        linkedinUrl: r.linkedinUrl,
        portfolioUrl: r.portfolioUrl,
        isVerified: r.isVerified,
        verifiedAt: r.verifiedAt,
        isActive: r.isActive,
        referralCount: r._count.referrals,
        rewardCount: r._count.rewards,
        participationCount: r._count.participations,
        createdAt: r.createdAt,
      })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async getRecruiterDetail(recruiterId: string) {
    const recruiter = await this.prisma.recruiterProfile.findUniqueOrThrow({
      where: { id: recruiterId },
      include: {
        rewards: {
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: {
            id: true,
            rewardAmount: true,
            currency: true,
            status: true,
            hiredAt: true,
            paidAt: true,
            createdAt: true,
          },
        },
        referrals: {
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: {
            mandate: {
              select: {
                id: true,
                title: true,
                organization: { select: { name: true } },
              },
            },
            candidateProfile: { select: { id: true, name: true, email: true } },
          },
        },
        _count: {
          select: { referrals: true, rewards: true, participations: true },
        },
      },
    });

    // Never return auth0Sub — strip it before returning
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { auth0Sub: _auth0Sub, ...safe } = recruiter as any;
    return safe;
  }

  private async getValidOrgId(actorId: string): Promise<string> {
    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { orgId: true },
    });
    if (actor?.orgId) return actor.orgId;
    const fallbackOrg = await this.prisma.organization.findFirst({
      select: { id: true },
    });
    if (!fallbackOrg) throw new Error('No valid organization found for audit trail');
    return fallbackOrg.id;
  }

  async verifyRecruiter(recruiterId: string, actorId: string) {
    const orgId = await this.getValidOrgId(actorId);

    const recruiter = await this.prisma.recruiterProfile.findUniqueOrThrow({
      where: { id: recruiterId },
      select: { id: true, email: true, name: true, isVerified: true },
    });

    return this.prisma.$transaction(async (tx) => {
      await tx.recruiterProfile.update({
        where: { id: recruiterId },
        data: { isVerified: true, verifiedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          orgId,
          userId: actorId,
          action: 'RECRUITER_VERIFIED',
          entityType: 'RECRUITER_PROFILE',
          entityId: recruiterId,
          changes: {
            before: { isVerified: recruiter.isVerified },
            after: { isVerified: true },
            targetEmail: recruiter.email,
            targetName: recruiter.name,
          },
        },
      });

      return { success: true, message: `Recruiter ${recruiter.name} verified` };
    });
  }

  async deactivateRecruiter(
    recruiterId: string,
    actorId: string,
    reason: string,
  ) {
    const orgId = await this.getValidOrgId(actorId);

    const recruiter = await this.prisma.recruiterProfile.findUniqueOrThrow({
      where: { id: recruiterId },
      select: { id: true, auth0Sub: true, email: true, name: true, isActive: true },
    });

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.recruiterProfile.update({
        where: { id: recruiterId },
        data: { isActive: false },
      });

      await tx.auditLog.create({
        data: {
          orgId,
          userId: actorId,
          action: 'RECRUITER_DEACTIVATED',
          entityType: 'RECRUITER_PROFILE',
          entityId: recruiterId,
          changes: {
            before: { isActive: true },
            after: { isActive: false },
            reason,
            targetEmail: recruiter.email,
            targetName: recruiter.name,
          },
        },
      });

      return {
        success: true,
        message: `Recruiter ${recruiter.name} deactivated`,
      };
    });

    await syncAuth0ActivationState(recruiter.auth0Sub, 'block', this.auth0Management);

    return result;
  }

  // ── Rewards ─────────────────────────────────────────────────────

  async listRewards(opts: {
    page?: number;
    limit?: number;
    status?: string;
    orgId?: string;
    recruiterId?: string;
    isAdmin?: boolean;
  }) {
    const {
      page = 1,
      limit = 20,
      status,
      orgId,
      recruiterId,
      isAdmin = false,
    } = opts;
    const where: any = {};
    if (status) where.status = status;
    if (orgId) where.orgId = orgId;
    if (recruiterId) where.recruiterId = recruiterId;

    const [rewards, total] = await this.prisma.$transaction([
      this.prisma.rewardTracking.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          recruiter: { select: { id: true, name: true, email: true } },
          referral: {
            include: {
              mandate: {
                select: {
                  id: true,
                  title: true,
                  organization: { select: { id: true, name: true } },
                },
              },
              candidateProfile: {
                select: { id: true, name: true, email: true },
              },
            },
          },
        },
      }),
      this.prisma.rewardTracking.count({ where }),
    ]);

    return {
      data: rewards.map((r) => ({
        id: r.id,
        status: r.status,
        currency: r.currency,
        // Only expose amounts to SUPPORT_ADMIN — caller passes isAdmin flag
        rewardAmount: isAdmin ? r.rewardAmount : null,
        hiredAt: r.hiredAt,
        joinedAt: r.joinedAt,
        payableFrom: getPayableFrom(r.joinedAt),
        tenureDays: REWARD_TENURE_DAYS,
        eligibleAt: r.eligibleAt,
        approvedAt: r.approvedAt,
        paidAt: r.paidAt,
        paymentRef: r.paymentRef ?? null,
        recruiterName: r.recruiter.name,
        recruiterEmail: r.recruiter.email,
        mandateTitle: r.referral.mandate.title,
        orgId: r.referral.mandate.organization.id,
        orgName: r.referral.mandate.organization.name,
        candidateName: r.referral.candidateProfile.name,
        candidateEmail: r.referral.candidateProfile.email,
        createdAt: r.createdAt,
      })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async settleReward(
    rewardId: string,
    actorId: string,
    dto: { paymentRef?: string; notes?: string },
  ) {
    const reward = await this.prisma.rewardTracking.findUnique({
      where: { id: rewardId },
      include: {
        recruiter: { select: { id: true, name: true, email: true } },
      },
    });
    if (!reward) {
      throw new NotFoundException('Reward record not found');
    }
    if (reward.status !== RewardStatus.APPROVED) {
      throw new BadRequestException(
        `Only APPROVED rewards can be settled as PAID (current status: ${reward.status})`,
      );
    }
    // Checked again here because older approvals were never tenure-gated
    const blocker = getPayoutBlocker(reward);
    if (blocker) throw new BadRequestException(blocker);

    const settledAt = new Date();
    const resolvedRef =
      dto.paymentRef?.trim() || `PAY-${settledAt.getTime().toString().slice(-6)}`;
    const noteText = dto.notes?.trim() || undefined;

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
    existingMeta.history = Array.isArray(existingMeta.history)
      ? existingMeta.history
      : [];
    existingMeta.history.push({
      action: 'PAYOUT_SETTLED',
      timestamp: settledAt.toISOString(),
      actorId,
      paymentRef: resolvedRef,
      ...(noteText ? { notes: noteText } : {}),
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.rewardTracking
        .update({
          where: { id: rewardId, status: RewardStatus.APPROVED },
          data: {
            status: RewardStatus.PAID,
            paidAt: settledAt,
            paymentRef: resolvedRef,
            notes: JSON.stringify(existingMeta),
          },
        })
        .catch(rejectStaleReward);

      await tx.auditLog.create({
        data: {
          orgId: reward.orgId,
          userId: actorId,
          action: 'REWARD_PAYOUT_SETTLED',
          entityType: 'REWARD_TRACKING',
          entityId: rewardId,
          changes: {
            before: { status: reward.status },
            after: { status: RewardStatus.PAID, paymentRef: resolvedRef },
            recruiterEmail: reward.recruiter?.email,
            recruiterName: reward.recruiter?.name,
            ...(noteText ? { notes: noteText } : {}),
          },
        },
      });

      return saved;
    });

    return {
      success: true,
      id: updated.id,
      status: updated.status,
      paidAt: updated.paidAt,
      paymentRef: updated.paymentRef,
      message: `Reward marked as paid (${updated.paymentRef})`,
    };
  }

  // ── Claim Scopes ────────────────────────────────────────────────

  async listClaimScopes(opts: {
    page?: number;
    limit?: number;
    orgId?: string;
    status?: string;
  }) {
    const { page = 1, limit = 20, orgId, status } = opts;
    const where: any = {};
    if (orgId) where.orgId = orgId;
    if (status) where.status = status;

    const [data, total] = await this.prisma.$transaction([
      this.prisma.claimScope.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.claimScope.count({ where }),
    ]);

    return {
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }
}

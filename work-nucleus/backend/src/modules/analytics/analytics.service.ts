import { Injectable, BadRequestException, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import {
  companyCandidateName,
  CONSENTED_REFERRAL_WHERE,
} from '../../common/candidate-consent';
import { ApplicationStatus, HiringPlanStatus, Prisma } from '@prisma/client';
import { AiCostService } from '../ai-cost/ai-cost.service';
import { BoundedTtlMap } from '../../common/cache/bounded-ttl-map';
import { generateWithFailover } from '../../common/ai/llm-transport.util';

const TTL_MS = 60 * 1000; // 1 minute

interface InsightMetrics {
  companyName: string;
  overview: object;
  funnel: unknown[];
  timeToHire: Awaited<ReturnType<AnalyticsService['getTimeToHire']>>;
  cost: Awaited<ReturnType<AnalyticsService['getCostTracking']>>;
  interviewerStats: Awaited<
    ReturnType<AnalyticsService['getInterviewerStats']>
  >;
  sourceEffectiveness: unknown[];
}

/** Keeps whole rows from the start of the list until maxChars of JSON are used. */
function takeRows<T>(rows: T[], maxChars: number): T[] {
  let used = 0;
  return rows.filter((row) => {
    used += JSON.stringify(row).length;
    return used <= maxChars;
  });
}

/**
 * Only Gemini may see people's names and pay. Groq gets interviewers as labels, and just the
 * numbers from the overview, whose recent activity lists name candidates and recruiters.
 */
function metricsForGroq(metrics: InsightMetrics, maxChars: number) {
  const maxListChars = maxChars / 3;
  return {
    companyName: metrics.companyName,
    overview: Object.fromEntries(
      Object.entries(metrics.overview).filter(
        ([, value]) => typeof value === 'number',
      ),
    ),
    funnel: metrics.funnel,
    sourceEffectiveness: metrics.sourceEffectiveness,
    timeToHire: {
      trend: metrics.timeToHire.trend,
      byGroup: takeRows(metrics.timeToHire.byGroup, maxListChars),
    },
    cost: takeRows(
      metrics.cost.map((plan) => ({
        title: plan.title,
        totalRoles: plan.totalRoles,
        filledRoles: plan.filledRoles,
        offersCount: plan.offersCount,
        overBudget: plan.remainingBudget < 0,
      })),
      maxListChars,
    ),
    interviewerStats: takeRows(
      metrics.interviewerStats.map((stats, index) => ({
        interviewer: `INTERVIEWER_${index + 1}`,
        totalInterviews: stats.totalInterviews,
        avgRating: stats.avgRating,
        avgFeedbackTimeHours: stats.avgFeedbackTimeHours,
        recommendations: stats.recommendations,
      })),
      maxListChars,
    ),
  };
}

/** The answer is still JSON text here, so each name is escaped to match. */
function restoreInterviewerNames(answer: string, names: string[]): string {
  return answer.replace(/INTERVIEWER_(\d+)/gi, (label, number) => {
    const name = names[Number(number) - 1];
    return name ? JSON.stringify(name).slice(1, -1) : label;
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days from applying or being referred to being hired. A same-day hire counts as one day. */
function daysToHire(startedAt: Date, hiredOn: Date): number {
  return Math.max(
    1,
    Math.ceil((hiredOn.getTime() - startedAt.getTime()) / DAY_MS),
  );
}

/** Rounded average, or 0 when there are no hires. */
export function averageDays(days: number[]): number {
  return days.length > 0
    ? Math.round(days.reduce((sum, d) => sum + d, 0) / days.length)
    : 0;
}

interface HiredReferral {
  id: string;
  createdAt: Date;
  reward: { eligibleAt: Date | null; hiredAt: Date | null } | null;
}

/**
 * Adds the hire date and the days it took to each hired referral. The Company and Talent Scouts
 * dashboards share this, so their time-to-hire numbers agree.
 *
 * The date is the first one recorded on the reward or the linked application, because the
 * referral's updatedAt moves with every later edit. Hires with no recorded date are left out.
 */
export function dateReferredHires<T extends HiredReferral>(
  referrals: T[],
  applications: { referralId: string | null; completedAt: Date | null }[],
): (T & { hiredOn: Date; days: number })[] {
  return referrals.flatMap((referral) => {
    const dates = [
      referral.reward?.eligibleAt,
      referral.reward?.hiredAt,
      ...applications
        .filter((app) => app.referralId === referral.id)
        .map((app) => app.completedAt),
    ].filter((date) => date != null);
    if (dates.length === 0) return [];

    const hiredOn = new Date(Math.min(...dates.map((date) => date.getTime())));
    return [
      { ...referral, hiredOn, days: daysToHire(referral.createdAt, hiredOn) },
    ];
  });
}

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);
  private memCache = new BoundedTtlMap<string, any>(500, TTL_MS);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly aiCost?: AiCostService,
  ) {}

  private async cached<T>(
    key: string,
    fn: () => Promise<T>,
    bypass = false,
  ): Promise<T> {
    if (!bypass) {
      const entry = this.memCache.get(key);
      if (entry !== undefined) return entry as T;
    }
    const result = await fn();
    this.memCache.set(key, result);
    return result;
  }

  async getOverview(
    orgId: string,
    opts: { includeHiringPlans?: boolean; fresh?: boolean } = {},
  ) {
    const includeHiringPlans = opts.includeHiringPlans !== false;
    if (!orgId) {
      return {
        activePlans: 0,
        totalRoles: 0,
        openRoles: 0,
        filledRoles: 0,
        fillRate: 0,
        pipelineCandidates: 0,
        selectedCount: 0,
        rejectedCount: 0,
        avgTimeToHire: 0,
        trend: [],
        activeMandates: 0,
        publishedMandates: 0,
        pendingReferrals: 0,
        rewardCommitments: 0,
        rewardBreakdown: {
          POTENTIAL: { count: 0, total: 0 },
          ELIGIBLE: { count: 0, total: 0 },
          PENDING_APPROVAL: { count: 0, total: 0 },
          APPROVED: { count: 0, total: 0 },
          PAID: { count: 0, total: 0 },
        },
        avgRewardPerHire: 0,
        recentPendingReferrals: [],
        recentActivity: [],
      };
    }
    return this.cached(
      `overview:${orgId}:${includeHiringPlans ? 'all' : 'mandates'}`,
      async () => {
        const publicPlanExclusion = {
          OR: [
            { notes: null },
            { notes: { not: { startsWith: '[MANDATE_PIPELINE:' } } },
          ],
        };
        const mandateAppScope = {
          OR: [
            { mandate: { orgId } },
            { hiringPlan: { orgId, notes: { startsWith: '[MANDATE_PIPELINE:' } } },
          ],
        };
        const [
          activePlans,
          totalRolesAgg,
          mandateOpeningsAgg,
          filledMandateOpeningsAgg,
          activeMandates,
          planPipeline,
          mandateAppPipeline,
          referralPipeline,
          planSelected,
          mandateDirectSelected,
          referralSelected,
          planRejected,
          mandateDirectRejected,
          referralRejected,
        ] = await Promise.all([
          includeHiringPlans
            ? this.prisma.hiringPlan.count({
                where: { orgId, status: HiringPlanStatus.ACTIVE, ...publicPlanExclusion },
              })
            : Promise.resolve(0),
          includeHiringPlans
            ? this.prisma.hiringPlan.aggregate({
                where: {
                  orgId,
                  status: {
                    in: [HiringPlanStatus.ACTIVE, HiringPlanStatus.COMPLETED],
                  },
                  ...publicPlanExclusion,
                },
                _sum: { totalRoles: true, filledRoles: true },
              })
            : Promise.resolve({ _sum: { totalRoles: 0, filledRoles: 0 } }),
          this.prisma.mandate.aggregate({
            where: { orgId, status: 'ACTIVE' },
            _sum: { numberOfOpenings: true },
          }),
          this.prisma.mandate.aggregate({
            where: { orgId, status: 'FILLED' },
            _sum: { numberOfOpenings: true },
          }),
          this.prisma.mandate.count({ where: { orgId, status: 'ACTIVE' } }),
          includeHiringPlans
            ? this.prisma.candidateApplication.count({
                where: {
                  hiringPlan: { orgId, ...publicPlanExclusion },
                  mandateId: null,
                  status: ApplicationStatus.ACTIVE,
                },
              })
            : Promise.resolve(0),
          this.prisma.candidateApplication.count({
            where: {
              ...mandateAppScope,
              referralId: null,
              status: ApplicationStatus.ACTIVE,
            },
          }),
          this.prisma.referral.count({
            where: {
              mandate: { orgId },
              status: {
                in: [
                  'PENDING_CONSENT',
                  'CONSENT_REQUESTED',
                  'CANDIDATE_ACCEPTED',
                  'ACTIVATED',
                  'UNDER_REVIEW',
                  'SHORTLISTED',
                  'INTERVIEW',
                ],
              },
            },
          }),
          includeHiringPlans
            ? this.prisma.candidateApplication.count({
                where: {
                  hiringPlan: { orgId, ...publicPlanExclusion },
                  mandateId: null,
                  referralId: null,
                  status: ApplicationStatus.SELECTED,
                },
              })
            : Promise.resolve(0),
          this.prisma.candidateApplication.count({
            where: {
              ...mandateAppScope,
              referralId: null,
              status: ApplicationStatus.SELECTED,
            },
          }),
          this.prisma.referral.count({
            where: { mandate: { orgId }, status: { in: ['SELECTED', 'HIRED'] } },
          }),
          includeHiringPlans
            ? this.prisma.candidateApplication.count({
                where: {
                  hiringPlan: { orgId, ...publicPlanExclusion },
                  mandateId: null,
                  referralId: null,
                  status: ApplicationStatus.REJECTED,
                },
              })
            : Promise.resolve(0),
          this.prisma.candidateApplication.count({
            where: {
              ...mandateAppScope,
              referralId: null,
              status: ApplicationStatus.REJECTED,
            },
          }),
          this.prisma.referral.count({
            where: {
              mandate: { orgId },
              status: { in: ['REJECTED', 'CANDIDATE_DECLINED', 'WITHDRAWN'] },
            },
          }),
        ]);

        const planTotal = includeHiringPlans ? (totalRolesAgg._sum.totalRoles || 0) : 0;
        const planFilled = includeHiringPlans ? (totalRolesAgg._sum.filledRoles || 0) : 0;
        const mandateOpenings =
          mandateOpeningsAgg._sum.numberOfOpenings ||
          (activeMandates > 0 ? activeMandates : 0);
        const mandateFilled = filledMandateOpeningsAgg._sum.numberOfOpenings || 0;

        const totalRoles = planTotal + mandateOpenings + mandateFilled;
        const filledRoles = planFilled + mandateFilled;
        const openRoles = Math.max(0, planTotal - planFilled) + mandateOpenings;
        const fillRate =
          totalRoles > 0 ? Math.round((filledRoles / totalRoles) * 100) : 0;

        const pipelineCandidates =
          planPipeline + mandateAppPipeline + referralPipeline;
        const selectedCount = planSelected + mandateDirectSelected + referralSelected;
        const rejectedCount = planRejected + mandateDirectRejected + referralRejected;

        // Avg time-to-hire across everyone selected or hired
        const hires = await this.getHires(orgId, includeHiringPlans);
        const avgTimeToHire = averageDays(hires.map((hire) => hire.days));

      // 6-month trend (plans created per month)
      const sixMonthsAgo = new Date();
      // Day 1 first: on the 29th-31st, setMonth would skip past shorter months
      sixMonthsAgo.setDate(1);
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

      const recentPlans = await this.prisma.hiringPlan.findMany({
        where: { orgId, createdAt: { gte: sixMonthsAgo }, ...publicPlanExclusion },
        select: { createdAt: true },
      });

      const trend: { month: string; count: number }[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date();
        d.setDate(1);
        d.setMonth(d.getMonth() - i);
        const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const count = recentPlans.filter((p) => {
          const pd = new Date(p.createdAt);
          return (
            pd.getFullYear() === d.getFullYear() &&
            pd.getMonth() === d.getMonth()
          );
        }).length;
        trend.push({ month: monthKey, count });
      }

      // People waiting for a first review: referred candidates who gave consent, and direct
      // applicants still in a screening stage or not yet placed in one. Filled and closed
      // mandates can't reopen, so nobody left on them needs a review
      const reviewableMandate: Prisma.MandateWhereInput = {
        orgId,
        status: { notIn: ['FILLED', 'CLOSED'] },
      };
      const reviewableReferrals: Prisma.ReferralWhereInput = {
        mandate: reviewableMandate,
        status: { in: ['CANDIDATE_ACCEPTED', 'ACTIVATED', 'UNDER_REVIEW'] },
        AND: [CONSENTED_REFERRAL_WHERE],
      };
      const unreviewedApplicants: Prisma.CandidateApplicationWhereInput = {
        mandate: reviewableMandate,
        referralId: null, // referred candidates are counted by their referral
        status: ApplicationStatus.ACTIVE,
        OR: [
          { currentStageId: null },
          { currentStage: { stageType: 'SCREENING' } },
        ],
      };

      // Marketplace KPIs
      const [
        publishedMandates,
        reviewableReferralCount,
        unreviewedApplicantCount,
        rewardCommitmentsAgg,
        referralsToReview,
        applicantsToReview,
        recentActivityRaw,
        rewardBreakdownRaw,
      ] = await Promise.all([
        this.prisma.mandate.count({
          where: { orgId, status: { not: 'DRAFT' } },
        }),
        this.prisma.referral.count({ where: reviewableReferrals }),
        this.prisma.candidateApplication.count({ where: unreviewedApplicants }),
        this.prisma.rewardTracking.aggregate({
          where: { orgId, status: 'POTENTIAL' },
          _sum: { rewardAmount: true },
        }),
        this.prisma.referral.findMany({
          where: reviewableReferrals,
          orderBy: { updatedAt: 'desc' },
          take: 5,
          include: {
            candidateProfile: {
              select: { name: true, currentDesignation: true },
            },
            mandate: { select: { title: true } },
          },
        }),
        this.prisma.candidateApplication.findMany({
          where: unreviewedApplicants,
          orderBy: { stageEnteredAt: 'desc' },
          take: 5,
          select: {
            id: true,
            mandateId: true,
            stageEnteredAt: true,
            candidate: { select: { name: true, currentRole: true } },
            mandate: { select: { title: true } },
          },
        }),
        this.prisma.referral.findMany({
          where: { mandate: { orgId } },
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: {
            candidateProfile: { select: { name: true } },
            consent: { select: { status: true } },
            recruiter: { select: { name: true } },
            mandate: { select: { title: true } },
          },
        }),
        this.prisma.rewardTracking.groupBy({
          by: ['status'],
          where: { orgId },
          _sum: { rewardAmount: true },
          _count: { id: true },
        }),
      ]);

      // Direct applicants join the same review list, with the fields the dashboard shows
      const recentPendingReferrals = [
        ...referralsToReview,
        ...applicantsToReview.map((app) => ({
          id: app.id,
          mandateId: app.mandateId,
          updatedAt: app.stageEnteredAt,
          candidateProfile: {
            name: app.candidate.name,
            currentDesignation: app.candidate.currentRole,
          },
          mandate: app.mandate,
        })),
      ]
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, 5);

      const rewardBreakdown: Record<string, { count: number; total: number }> = {
        POTENTIAL: { count: 0, total: 0 },
        ELIGIBLE: { count: 0, total: 0 },
        PENDING_APPROVAL: { count: 0, total: 0 },
        APPROVED: { count: 0, total: 0 },
        PAID: { count: 0, total: 0 },
      };
      for (const item of rewardBreakdownRaw) {
        rewardBreakdown[item.status] = {
          count: item._count.id,
          total: Number(item._sum.rewardAmount ?? 0),
        };
      }
      const paidOrApprovedHires =
        (rewardBreakdown['PAID']?.count || 0) +
        (rewardBreakdown['APPROVED']?.count || 0);
      const totalPaidOrApproved =
        (rewardBreakdown['PAID']?.total || 0) +
        (rewardBreakdown['APPROVED']?.total || 0);
      const avgRewardPerHire =
        paidOrApprovedHires > 0
          ? Math.round(totalPaidOrApproved / paidOrApprovedHires)
          : 0;

      return {
        activePlans,
        totalRoles,
        openRoles,
        filledRoles,
        fillRate,
        pipelineCandidates,
        selectedCount,
        rejectedCount,
        avgTimeToHire,
        trend,
        activeMandates,
        // Lets the "Create mandate" step stay done after the last active mandate closes
        publishedMandates,
        // Includes direct applicants. The name is kept for the dashboard and the sidebar badge
        pendingReferrals: reviewableReferralCount + unreviewedApplicantCount,
        rewardCommitments:
          rewardCommitmentsAgg._sum.rewardAmount?.toNumber() || 0,
        rewardBreakdown,
        avgRewardPerHire,
        recentPendingReferrals,
        recentActivity: recentActivityRaw.map((r) => ({
          id: `ref-${r.id}`,
          type: 'referral',
          title: `${r.recruiter?.name || 'Someone'} referred ${companyCandidateName(r)} for ${r.mandate?.title || 'a role'}`,
          timestamp: r.createdAt.toISOString(),
        })),
      };
    }, opts.fresh === true);
  }

  async getPipelineFunnel(
    orgId: string,
    hiringPlanId?: string,
    opts: { includeHiringPlans?: boolean; fresh?: boolean } = {},
  ) {
    const includeHiringPlans = opts.includeHiringPlans !== false;
    if (!orgId) return [];
    const cacheKey = hiringPlanId
      ? `funnel:${orgId}:${hiringPlanId}`
      : `funnel:${orgId}:${includeHiringPlans ? 'all' : 'mandates'}`;
    return this.cached(
      cacheKey,
      async () => {
        const orgScope = includeHiringPlans
          ? { hiringPlan: { orgId } }
          : {
              OR: [
                { mandate: { orgId } },
                { hiringPlan: { orgId, notes: { startsWith: '[MANDATE_PIPELINE:' } } },
              ],
            };
        const planFilter = hiringPlanId
          ? { AND: [orgScope, { hiringPlanId }] }
          : orgScope;

        const stages = await this.prisma.pipelineStage.findMany({
          where: planFilter,
          orderBy: { stageOrder: 'asc' },
          select: { id: true, name: true, stageType: true, stageOrder: true },
        });

      if (stages.length === 0) {
        const referrals = hiringPlanId
          ? await this.prisma.referral.findMany({
              where: {
                mandate: { orgId },
                candidateProfile: {
                  applications: { some: { hiringPlanId } },
                },
              },
              select: { status: true },
            })
          : await this.prisma.referral.findMany({
              where: { mandate: { orgId } },
              select: { status: true },
            });

        if (referrals.length > 0) {
          const totalReferred = referrals.length;
          const totalConsented = referrals.filter(
            (r) =>
              ![
                'PENDING_CONSENT',
                'CONSENT_REQUESTED',
                'CANDIDATE_DECLINED',
              ].includes(r.status),
          ).length;
          const totalScreened = referrals.filter((r) =>
            [
              'UNDER_REVIEW',
              'SHORTLISTED',
              'INTERVIEW',
              'SELECTED',
              'HIRED',
            ].includes(r.status),
          ).length;
          const totalInterviewed = referrals.filter((r) =>
            ['INTERVIEW', 'SELECTED', 'HIRED'].includes(r.status),
          ).length;
          const totalHired = referrals.filter((r) =>
            ['SELECTED', 'HIRED'].includes(r.status),
          ).length;

          return [
            {
              id: 'stage-referred',
              name: 'Referred',
              stageType: 'SOURCING',
              stageOrder: 1,
              entered: totalReferred,
              passed: totalConsented,
              rejected: referrals.filter(
                (r) => r.status === 'CANDIDATE_DECLINED',
              ).length,
              passThroughRate:
                totalReferred > 0
                  ? Math.round((totalConsented / totalReferred) * 100)
                  : 0,
              conversionRate:
                totalReferred > 0
                  ? Math.round((totalConsented / totalReferred) * 100)
                  : 0,
              avgDays: 0,
            },
            {
              id: 'stage-consented',
              name: 'Consented',
              stageType: 'CONSENT',
              stageOrder: 2,
              entered: totalConsented,
              passed: totalScreened,
              rejected: referrals.filter((r) => r.status === 'REJECTED').length,
              passThroughRate:
                totalConsented > 0
                  ? Math.round((totalScreened / totalConsented) * 100)
                  : 0,
              conversionRate:
                totalConsented > 0
                  ? Math.round((totalScreened / totalConsented) * 100)
                  : 0,
              avgDays: 0,
            },
            {
              id: 'stage-screened',
              name: 'Screened',
              stageType: 'SCREENING',
              stageOrder: 3,
              entered: totalScreened,
              passed: totalInterviewed,
              rejected: 0,
              passThroughRate:
                totalScreened > 0
                  ? Math.round((totalInterviewed / totalScreened) * 100)
                  : 0,
              conversionRate:
                totalScreened > 0
                  ? Math.round((totalInterviewed / totalScreened) * 100)
                  : 0,
              avgDays: 0,
            },
            {
              id: 'stage-interviewed',
              name: 'Interviewed',
              stageType: 'INTERVIEW',
              stageOrder: 4,
              entered: totalInterviewed,
              passed: totalHired,
              rejected: 0,
              passThroughRate:
                totalInterviewed > 0
                  ? Math.round((totalHired / totalInterviewed) * 100)
                  : 0,
              conversionRate:
                totalInterviewed > 0
                  ? Math.round((totalHired / totalInterviewed) * 100)
                  : 0,
              avgDays: 0,
            },
            {
              id: 'stage-hired',
              name: 'Hired',
              stageType: 'HIRED',
              stageOrder: 5,
              entered: totalHired,
              passed: totalHired,
              rejected: 0,
              passThroughRate: totalReferred > 0 ? 100 : 0,
              conversionRate:
                totalReferred > 0
                  ? Math.round((totalHired / totalReferred) * 100)
                  : 0,
              avgDays: 0,
            },
          ];
        }
      }

      type StageGroup = {
        id: string;
        name: string;
        stageType: string;
        stageOrder: number;
        stageIds: string[];
        firstIndex: number;
      };

      const stageGroups = new Map<string, StageGroup>();
      stages.forEach((stage, index) => {
        const displayName = (stage.name || '').trim() || `Stage ${stage.stageOrder}`;
        const key = displayName.toLowerCase();
        const existing = stageGroups.get(key);
        if (existing) {
          existing.stageIds.push(stage.id);
          if (stage.stageOrder < existing.stageOrder) {
            existing.stageOrder = stage.stageOrder;
          }
        } else {
          stageGroups.set(key, {
            id: stage.id,
            name: displayName,
            stageType: stage.stageType,
            stageOrder: stage.stageOrder,
            stageIds: [stage.id],
            firstIndex: index,
          });
        }
      });

      const mergedStages = Array.from(stageGroups.values()).sort(
        (a, b) => a.stageOrder - b.stageOrder || a.firstIndex - b.firstIndex,
      );

      const stageData = await Promise.all(
        mergedStages.map(async (group) => {
          const stageFilter =
            group.stageIds.length === 1
              ? group.stageIds[0]
              : { in: group.stageIds };

          const [entered, passed, rejected, histories] = await Promise.all([
            this.prisma.candidateStageHistory.count({
              where: { stageId: stageFilter, application: planFilter },
            }),
            this.prisma.candidateStageHistory.count({
              where: {
                stageId: stageFilter,
                outcome: 'PASSED',
                application: planFilter,
              },
            }),
            this.prisma.candidateStageHistory.count({
              where: {
                stageId: stageFilter,
                outcome: 'REJECTED',
                application: planFilter,
              },
            }),
            this.prisma.candidateStageHistory.findMany({
              where: {
                stageId: stageFilter,
                exitedAt: { not: null },
                application: planFilter,
              },
              select: { enteredAt: true, exitedAt: true },
            }),
          ]);

          let avgDays = 0;
          if (histories.length > 0) {
            const totalDays = histories.reduce((sum, h) => {
              return (
                sum +
                Math.ceil(
                  (new Date(h.exitedAt!).getTime() -
                    new Date(h.enteredAt).getTime()) /
                    (1000 * 60 * 60 * 24),
                )
              );
            }, 0);
            avgDays = Math.round(totalDays / histories.length);
          }

          const passThroughRate =
            entered > 0 ? Math.round((passed / entered) * 100) : 0;

          return {
            id: group.id,
            name: group.name,
            stageType: group.stageType,
            stageOrder: group.stageOrder,
            entered,
            passed,
            rejected,
            passThroughRate,
            avgDays,
          };
        }),
      );

      return stageData;
    }, opts.fresh === true);
  }

  /** Everyone the company has hired, each counted once, with how long the hire took. */
  private async getHires(orgId: string, includeHiringPlans: boolean) {
    const [apps, referrals] = await Promise.all([
      this.prisma.candidateApplication.findMany({
        where: {
          ...(includeHiringPlans
            ? { hiringPlan: { orgId } }
            : {
                OR: [
                  { mandate: { orgId } },
                  {
                    hiringPlan: {
                      orgId,
                      notes: { startsWith: '[MANDATE_PIPELINE:' },
                    },
                  },
                ],
              }),
          status: ApplicationStatus.SELECTED,
          completedAt: { not: null },
        },
        select: {
          referralId: true,
          appliedAt: true,
          completedAt: true,
          hiringPlan: {
            select: {
              designation: true,
              department: true,
              quarter: true,
              year: true,
            },
          },
        },
      }),
      this.prisma.referral.findMany({
        where: {
          mandate: { orgId },
          status: { in: ['SELECTED', 'HIRED'] },
        },
        select: {
          id: true,
          createdAt: true,
          mandate: { select: { title: true, department: true } },
          reward: { select: { eligibleAt: true, hiredAt: true } },
        },
      }),
    ]);

    // A referred hire usually has an application too. It helps date the hire, but the person
    // is only counted through the referral.
    const hiredReferralIds = new Set(referrals.map((ref) => ref.id));
    const directHires = apps
      .filter((app) => !app.referralId || !hiredReferralIds.has(app.referralId))
      .map((app) => ({
        role: app.hiringPlan.designation,
        department: app.hiringPlan.department,
        quarter: `Q${app.hiringPlan.quarter} ${app.hiringPlan.year}`,
        hiredOn: app.completedAt!,
        days: daysToHire(app.appliedAt, app.completedAt!),
      }));
    const referredHires = dateReferredHires(referrals, apps).map((ref) => ({
      role: ref.mandate.title,
      department: ref.mandate.department || 'General',
      quarter: `Q${Math.floor(ref.hiredOn.getMonth() / 3) + 1} ${ref.hiredOn.getFullYear()}`,
      hiredOn: ref.hiredOn,
      days: ref.days,
    }));
    return [...directHires, ...referredHires];
  }

  async getTimeToHire(
    orgId: string,
    groupBy: 'role' | 'department' | 'quarter' = 'department',
    opts: { includeHiringPlans?: boolean; fresh?: boolean } = {},
  ) {
    const includeHiringPlans = opts.includeHiringPlans !== false;
    if (!orgId) {
      return { byGroup: [], trend: [] };
    }
    return this.cached(
      `tth:${orgId}:${groupBy}:${includeHiringPlans ? 'all' : 'mandates'}`,
      async () => {
        const hires = await this.getHires(orgId, includeHiringPlans);

      const groups: Record<string, number[]> = {};
      for (const hire of hires) {
        let key: string;
        if (groupBy === 'role') key = hire.role;
        else if (groupBy === 'quarter') key = hire.quarter;
        else key = hire.department;

        if (!groups[key]) groups[key] = [];
        groups[key].push(hire.days);
      }

      const result = Object.entries(groups).map(([key, days]) => {
        const sorted = [...days].sort((a, b) => a - b);
        return {
          group: key,
          count: days.length,
          avg: averageDays(days),
          median: sorted[Math.floor(sorted.length / 2)],
          min: sorted[0],
          max: sorted[sorted.length - 1],
        };
      });

      // 12-month trend. 0 means nobody was hired that month: a real average is at least 1
      const trend: { month: string; avgDays: number }[] = [];
      for (let i = 11; i >= 0; i--) {
        const d = new Date();
        // Day 1 first: on the 29th-31st, setMonth would skip past shorter months
        d.setDate(1);
        d.setMonth(d.getMonth() - i);
        const monthHires = hires.filter(
          (hire) =>
            hire.hiredOn.getFullYear() === d.getFullYear() &&
            hire.hiredOn.getMonth() === d.getMonth(),
        );
        trend.push({
          month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
          avgDays: averageDays(monthHires.map((hire) => hire.days)),
        });
      }

      return { byGroup: result, trend };
    }, opts.fresh === true);
  }

  async getCostTracking(orgId: string, opts: { fresh?: boolean } = {}) {
    if (!orgId) return [];
    return this.cached(`cost:${orgId}`, async () => {
      const plans = await this.prisma.hiringPlan.findMany({
        where: {
          orgId,
          status: { in: [HiringPlanStatus.ACTIVE, HiringPlanStatus.COMPLETED] },
          OR: [
            { notes: null },
            { notes: { not: { startsWith: '[MANDATE_PIPELINE:' } } },
          ],
        },
        select: {
          id: true,
          title: true,
          budgetMin: true,
          budgetMax: true,
          currency: true,
          totalRoles: true,
          filledRoles: true,
        },
      });

      const result = await Promise.all(
        plans.map(async (plan) => {
          const offers = await this.prisma.selectionDecision.findMany({
            where: {
              application: { hiringPlanId: plan.id },
              decision: 'SELECTED',
              offerCtc: { not: null },
            },
            select: { offerCtc: true },
          });

          const totalSpent = offers.reduce((s, o) => s + Number(o.offerCtc), 0);
          const avgOfferCtc =
            offers.length > 0 ? Math.round(totalSpent / offers.length) : 0;

          return {
            planId: plan.id,
            title: plan.title,
            budgetMin: Number(plan.budgetMin),
            budgetMax: Number(plan.budgetMax),
            currency: plan.currency,
            totalRoles: plan.totalRoles,
            filledRoles: plan.filledRoles,
            offersCount: offers.length,
            avgOfferCtc,
            totalSpent,
            remainingBudget:
              Number(plan.budgetMax) * plan.totalRoles - totalSpent,
          };
        }),
      );

      return result;
    }, opts.fresh === true);
  }

  async getInterviewerStats(
    orgId: string,
    opts: { includeHiringPlans?: boolean; fresh?: boolean } = {},
  ) {
    const includeHiringPlans = opts.includeHiringPlans !== false;
    if (!orgId) return [];
    return this.cached(
      `interviewers:${orgId}:${includeHiringPlans ? 'all' : 'mandates'}`,
      async () => {
        const feedbacks = await this.prisma.interviewFeedback.findMany({
          where: {
            application: includeHiringPlans
              ? { hiringPlan: { orgId } }
              : {
                  OR: [
                    { mandate: { orgId } },
                    {
                      hiringPlan: {
                        orgId,
                        notes: { startsWith: '[MANDATE_PIPELINE:' },
                      },
                    },
                  ],
                },
            isSubmitted: true,
          },
        include: {
          interviewer: { select: { id: true, name: true } },
        },
      });

      const interviewerMap: Record<
        string,
        {
          id: string;
          name: string;
          totalInterviews: number;
          ratingSum: number;
          recommendations: Record<string, number>;
          feedbackTimes: number[];
        }
      > = {};

      for (const fb of feedbacks) {
        const iId = fb.interviewer.id;
        if (!interviewerMap[iId]) {
          interviewerMap[iId] = {
            id: iId,
            name: fb.interviewer.name,
            totalInterviews: 0,
            ratingSum: 0,
            recommendations: {},
            feedbackTimes: [],
          };
        }
        const m = interviewerMap[iId];
        m.totalInterviews++;
        m.ratingSum += fb.overallRating;
        m.recommendations[fb.recommendation] =
          (m.recommendations[fb.recommendation] || 0) + 1;

        // Feedback time (created to submitted)
        if (fb.submittedAt) {
          const hours = Math.ceil(
            (new Date(fb.submittedAt).getTime() -
              new Date(fb.createdAt).getTime()) /
              (1000 * 60 * 60),
          );
          m.feedbackTimes.push(hours);
        }
      }

      return Object.values(interviewerMap)
        .map((m) => ({
          id: m.id,
          name: m.name,
          totalInterviews: m.totalInterviews,
          avgRating: Math.round((m.ratingSum / m.totalInterviews) * 10) / 10,
          avgFeedbackTimeHours:
            m.feedbackTimes.length > 0
              ? Math.round(
                  m.feedbackTimes.reduce((s, t) => s + t, 0) /
                    m.feedbackTimes.length,
                )
              : 0,
          recommendations: m.recommendations,
        }))
        .sort((a, b) => b.totalInterviews - a.totalInterviews);
    }, opts.fresh === true);
  }

  async getHiringProgress(orgId: string, opts: { fresh?: boolean } = {}) {
    if (!orgId) return [];
    return this.cached(`progress:${orgId}`, async () => {
      const plans = await this.prisma.hiringPlan.findMany({
        where: {
          orgId,
          status: { in: [HiringPlanStatus.ACTIVE, HiringPlanStatus.COMPLETED] },
          OR: [
            { notes: null },
            { notes: { not: { startsWith: '[MANDATE_PIPELINE:' } } },
          ],
        },
        select: {
          id: true,
          title: true,
          quarter: true,
          year: true,
          totalRoles: true,
          filledRoles: true,
          status: true,
          _count: {
            select: {
              applications: { where: { status: ApplicationStatus.ACTIVE } },
            },
          },
        },
        orderBy: [{ year: 'desc' }, { quarter: 'desc' }],
      });

      return plans.map((p) => ({
        id: p.id,
        title: p.title,
        quarter: p.quarter,
        year: p.year,
        totalRoles: p.totalRoles,
        filledRoles: p.filledRoles,
        inPipeline: p._count.applications,
        progress:
          p.totalRoles > 0
            ? Math.round((p.filledRoles / p.totalRoles) * 100)
            : 0,
        status: p.status,
      }));
    }, opts.fresh === true);
  }

  async getSourceEffectiveness(
    orgId: string,
    opts: { includeHiringPlans?: boolean; fresh?: boolean } = {},
  ) {
    const includeHiringPlans = opts.includeHiringPlans !== false;
    if (!orgId) return [];
    return this.cached(
      `sources:${orgId}:${includeHiringPlans ? 'all' : 'mandates'}`,
      async () => {
        const apps = await this.prisma.candidateApplication.findMany({
          where: includeHiringPlans
            ? { hiringPlan: { orgId } }
            : {
                OR: [
                  { mandate: { orgId } },
                  {
                    hiringPlan: {
                      orgId,
                      notes: { startsWith: '[MANDATE_PIPELINE:' },
                    },
                  },
                ],
              },
          select: {
          id: true,
          status: true,
          totalScore: true,
          appliedAt: true,
          completedAt: true,
          candidate: { select: { source: true } },
        },
      });

      const sourceMap: Record<
        string,
        {
          candidates: number;
          selected: number;
          scores: number[];
          times: number[];
        }
      > = {};

      for (const a of apps) {
        const src = a.candidate.source;
        if (!sourceMap[src]) {
          sourceMap[src] = {
            candidates: 0,
            selected: 0,
            scores: [],
            times: [],
          };
        }
        sourceMap[src].candidates++;
        if (a.status === ApplicationStatus.SELECTED) sourceMap[src].selected++;
        if (a.totalScore) sourceMap[src].scores.push(Number(a.totalScore));
        if (a.completedAt) {
          const days = Math.ceil(
            (new Date(a.completedAt).getTime() -
              new Date(a.appliedAt).getTime()) /
              (1000 * 60 * 60 * 24),
          );
          sourceMap[src].times.push(days);
        }
      }

      return Object.entries(sourceMap)
        .map(([source, data]) => ({
          source,
          candidates: data.candidates,
          selected: data.selected,
          selectionRate:
            data.candidates > 0
              ? Math.round((data.selected / data.candidates) * 100)
              : 0,
          avgScore:
            data.scores.length > 0
              ? Math.round(
                  data.scores.reduce((s, v) => s + v, 0) / data.scores.length,
                )
              : 0,
          avgTimeToHire:
            data.times.length > 0
              ? Math.round(
                  data.times.reduce((s, v) => s + v, 0) / data.times.length,
                )
              : 0,
        }))
        .sort((a, b) => b.candidates - a.candidates);
    }, opts.fresh === true);
  }

  async getLatestInsights(orgId: string) {
    if (!orgId) return { insights: [], generatedAt: null, generatedBy: null };
    const record = await this.prisma.dashboardInsight.findFirst({
      where: { orgId },
      orderBy: { generatedAt: 'desc' },
      include: { user: { select: { id: true, name: true } } },
    });

    if (!record) return { insights: [], generatedAt: null, generatedBy: null };

    return {
      insights: record.insights,
      generatedAt: record.generatedAt.toISOString(),
      generatedBy: record.user,
    };
  }

  async generateInsights(orgId: string, userId: string) {
    // Gather all analytics
    const [overview, funnel, timeToHire, cost, interviewerStats, sources] =
      await Promise.all([
        this.getOverview(orgId),
        this.getPipelineFunnel(orgId),
        this.getTimeToHire(orgId),
        this.getCostTracking(orgId),
        this.getInterviewerStats(orgId),
        this.getSourceEffectiveness(orgId),
      ]);

    const org = await this.prisma.organization.findFirst({
      where: { id: orgId },
    });
    const payload = {
      companyName: org?.name || 'Company',
      overview,
      funnel,
      timeToHire,
      cost,
      interviewerStats,
      sourceEffectiveness: sources,
    };

    let insightsData: any[] = [];
    try {
      const systemPrompt = `You are an expert HR Data Analyst. Analyze the following hiring metrics for ${payload.companyName}.
Return exactly a JSON array of objects representing actionable insights.
Format:
[
  {
    "title": "Short descriptive title",
    "description": "Detailed explanation of what the data shows",
    "severity": "info" | "warning" | "critical",
    "category": "funnel" | "cost" | "sourcing" | "interviewing",
    "recommendation": "Actionable next step"
  }
]
Do not return any markdown formatting outside of the JSON block.`;

      const { text, provider } = await generateWithFailover(
        {
          agentName: 'analytics.insights',
          orgId,
          systemInstruction: systemPrompt,
          prompt: `Here is the data:\n${JSON.stringify(payload)}`,
          output: 'array',
          accept: (insights) =>
            insights.length > 0 &&
            insights.every(
              (insight: any) =>
                typeof insight?.title === 'string' &&
                typeof insight?.description === 'string',
            ),
          temperature: 0.3,
          models: ['override', 'heavy'],
          timeoutMs: 12_000,
          deadlineMs: 24_000,
          groq: {
            prompt: (maxChars) =>
              `Interviewers are given as labels. When you mention one, copy the label exactly, for example INTERVIEWER_1.\nHere is the data:\n${JSON.stringify(metricsForGroq(payload, maxChars))}`,
            maxOutputTokens: 2_000,
          },
        },
        { config: this.config, aiCost: this.aiCost },
      );
      insightsData = JSON.parse(
        provider === 'groq'
          ? restoreInterviewerNames(
              text,
              interviewerStats.map((stats) => stats.name),
            )
          : text,
      );
    } catch (err: any) {
      this.logger.warn(
        `AI insights generation failed (${err?.message || err}). Falling back to analytical heuristic insights.`,
      );
    }

    // Fallback: If no AI provider gave a usable answer, generate data-driven heuristic insights
    if (!insightsData || insightsData.length === 0) {
      insightsData = this.generateRuleBasedInsights(payload);
    }

    // Persist to database
    const record = await this.prisma.dashboardInsight.create({
      data: {
        orgId,
        generatedBy: userId,
        insights: insightsData,
      },
      include: { user: { select: { id: true, name: true } } },
    });

    return {
      insights: record.insights,
      generatedAt: record.generatedAt.toISOString(),
      generatedBy: record.user,
    };
  }

  private generateRuleBasedInsights(payload: any): any[] {
    const insights: any[] = [];
    const company = payload.companyName || 'Quest';
    const overview = payload.overview || {};
    const funnel = Array.isArray(payload.funnel) ? payload.funnel : [];
    const inPipeline = overview.pipelineCandidates || overview.inPipeline || 0;
    const activeMandates = overview.activeMandates || 0;
    const openRoles = overview.openRoles || 0;
    const avgTimeToHire = overview.avgTimeToHire || 0;
    const sources = Array.isArray(payload.sourceEffectiveness)
      ? payload.sourceEffectiveness
      : [];

    // 1. Funnel & Stage Analysis
    if (funnel.length > 0 && inPipeline > 0) {
      const sortedStages = [...funnel].sort(
        (a, b) => (b.entered ?? b.count ?? 0) - (a.entered ?? a.count ?? 0),
      );
      const topStage = sortedStages[0];
      const topCount = topStage.entered ?? topStage.count ?? 0;
      const topName = topStage.name || topStage.stage || 'Screening';
      const topPercent = Math.round((topCount / inPipeline) * 100);
      insights.push({
        title: `${topName} Stage Pipeline Concentration`,
        description: `${topPercent}% of active candidates (${topCount} of ${inPipeline}) are currently in the ${topName} stage. Streamlining initial evaluation throughput will directly accelerate time-to-offer.`,
        severity: topPercent > 60 ? 'warning' : 'info',
        category: 'funnel',
        recommendation: `Schedule next-stage evaluations for candidates currently in ${topName} to maintain pipeline velocity.`,
      });
    } else if (inPipeline === 0) {
      insights.push({
        title: 'Candidate Pipeline Inactive',
        description: `${company} currently has no active candidates moving through hiring pipeline stages.`,
        severity: 'warning',
        category: 'funnel',
        recommendation:
          'Activate sourcing channels and encourage referral submissions across your hiring network.',
      });
    }

    // 2. Mandate & Open Role Sourcing Depth
    if (activeMandates > 0 || openRoles > 0) {
      const rolesCount = openRoles || activeMandates;
      const ratio = inPipeline > 0 ? (inPipeline / rolesCount).toFixed(1) : '0';
      const isHealthy = Number(ratio) >= 3;
      const mandateLabel = activeMandates === 1 ? 'active mandate' : 'active mandates';
      const roleLabel = rolesCount === 1 ? 'open role' : 'open roles';
      insights.push({
        title: 'Active Mandate Pipeline Coverage',
        description: `${company} has ${activeMandates} ${mandateLabel} across ${rolesCount} ${roleLabel} (${ratio}:1 candidate-to-role ratio).`,
        severity: isHealthy ? 'info' : 'warning',
        category: 'sourcing',
        recommendation: isHealthy
          ? 'Pipeline depth is adequate. Maintain focus on stage conversion and interviewer feedback SLA.'
          : 'Expand sourcing and referral rewards to build a target 4:1 applicant pool per open role.',
      });
    } else {
      insights.push({
        title: 'No Active Mandates Detected',
        description:
          'There are currently no active mandates or open roles configured.',
        severity: 'info',
        category: 'funnel',
        recommendation:
          'Create and publish new mandates in Recruiting to initiate candidate intake.',
      });
    }

    // 3. Time-to-Hire & SLA Benchmark
    if (avgTimeToHire > 0) {
      const isFast = avgTimeToHire <= 35;
      insights.push({
        title: isFast
          ? 'Time-to-Hire Within Benchmark'
          : 'Time-to-Hire Exceeds Benchmark',
        description: `Average completion velocity is currently tracking at ${avgTimeToHire} days, compared to the industry standard 35-day benchmark.`,
        severity: isFast ? 'info' : 'warning',
        category: 'funnel',
        recommendation: isFast
          ? 'Maintain rapid interviewer feedback turnaround times under 48 hours.'
          : 'Audit intermediate interview stages to remove scheduling bottlenecks.',
      });
    } else {
      insights.push({
        title: 'Time-to-Hire SLA Benchmarking',
        description:
          'Hiring turnaround is calibrated against a 35-day industry SLA benchmark. Metrics will continuously update as candidate evaluations progress.',
        severity: 'info',
        category: 'interviewing',
        recommendation:
          'Ensure hiring managers and recruiters submit interview feedback within 48 hours of each round.',
      });
    }

    // 4. Sourcing & Channel Insights
    if (sources.length > 0) {
      const topSource = sources[0];
      insights.push({
        title: `Primary Channel: ${topSource.source}`,
        description: `${topSource.source} is the leading sourcing channel with ${topSource.candidates} candidate submissions and ${topSource.selectionRate || 0}% selection rate.`,
        severity: 'info',
        category: 'sourcing',
        recommendation: `Capitalize on ${topSource.source} sourcing momentum while diversifying into secondary recruitment channels.`,
      });
    } else {
      insights.push({
        title: 'Referral & Channel Sourcing',
        description:
          'Referral-based hiring currently powers mandate talent discovery. Channel conversion benchmarks will populate as applications progress.',
        severity: 'info',
        category: 'sourcing',
        recommendation:
          'Engage team members and recruiters with mandate referral campaigns and incentives.',
      });
    }

    return insights;
  }
}

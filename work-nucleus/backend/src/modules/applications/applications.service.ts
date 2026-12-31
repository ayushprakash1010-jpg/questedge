import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AddToPipelineDto } from './dto/add-to-pipeline.dto';
import { MoveCandidateDto } from './dto/move-candidate.dto';
import { UpdateApplicationStatusDto } from './dto/update-status.dto';
import { ApplicationStatus, Prisma, ReferralStatus } from '@prisma/client';
import { ConfigService } from '@nestjs/config';

import { RewardsService } from '../rewards/rewards.service';
import { isHiredStatus, reverseRewardForDeselection } from '../rewards/reward-reversal';
import { AiCostService } from '../ai-cost/ai-cost.service';
import { NotificationsService } from '../notifications/notifications.service';
import { formatEducationSummary } from '../../common/candidate-profile.util';
import { withCurrentJobTitle } from '../../common/job-title';
import {
  MANDATE_PUBLIC_EMPLOYER_SELECT,
  publicApplicationEmployerName,
} from '../../common/organization-profile';
import {
  generateWithFailover,
  MAX_SOURCE_CHARS,
} from '../../common/ai/llm-transport.util';

const CHANGED_MEANWHILE =
  'Someone else just updated this candidate. Please refresh the page and try again.';

/** The scout sees this status while the candidate is in the given pipeline stage. */
function referralStatusForStage(stage: {
  stageOrder: number;
  stageType: string;
}): ReferralStatus {
  if (stage.stageType === 'OFFER' || stage.stageOrder >= 5) return ReferralStatus.SELECTED;
  if (stage.stageOrder === 4) return ReferralStatus.INTERVIEW;
  if (stage.stageOrder === 3) return ReferralStatus.SHORTLISTED;
  return stage.stageOrder === 2 ? ReferralStatus.UNDER_REVIEW : ReferralStatus.ACTIVATED;
}

@Injectable()
export class ApplicationsService {
  private readonly logger = new Logger(ApplicationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rewardsService: RewardsService,
    private readonly config: ConfigService,
    @Optional() private readonly aiCost?: AiCostService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private notifyCandidateApplicationUpdate(
    application: any,
    params: {
      orgId?: string;
      type: string;
      title: string;
      body: string;
      actionUrl?: string;
    },
  ) {
    const recipientEmail = application?.candidate?.email;
    const resolvedOrgId =
      params.orgId ||
      application?.hiringPlan?.orgId ||
      application?.mandate?.orgId;
    const recipientId =
      application?.candidateProfileId || application?.candidateId;
    if (!this.notifications || !resolvedOrgId || !recipientId || !recipientEmail) {
      return;
    }
    Promise.resolve(
      this.notifications.create({
        userId: recipientId,
        orgId: resolvedOrgId,
        type: params.type,
        title: params.title,
        body: params.body,
        entityType: 'APPLICATION',
        entityId: application.id,
        actionUrl: params.actionUrl || '/candidate/applications',
        toEmail: recipientEmail,
      }),
    ).catch(() => null);
  }

  async addToPipeline(hiringPlanId: string, dto: AddToPipelineDto, orgId?: string) {
    // P0-04: Verify the hiring plan belongs to the caller's org
    if (orgId) {
      const plan = await this.prisma.hiringPlan.findFirst({
        where: { id: hiringPlanId, orgId },
      });
      if (!plan) throw new NotFoundException('Hiring plan not found');
    }

    // Get the first stage
    const firstStage = await this.prisma.pipelineStage.findFirst({
      where: { hiringPlanId },
      orderBy: { stageOrder: 'asc' },
    });

    if (!firstStage) {
      throw new BadRequestException(
        'No pipeline stages configured. Set up the pipeline first.',
      );
    }

    // Check for duplicate application
    const existing = await this.prisma.candidateApplication.findUnique({
      where: {
        candidateId_hiringPlanId: {
          candidateId: dto.candidateId,
          hiringPlanId,
        },
      },
    });
    if (existing) {
      throw new ConflictException(
        'Candidate already applied to this hiring plan',
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const application = await tx.candidateApplication.create({
        data: {
          candidateId: dto.candidateId,
          hiringPlanId,
          currentStageId: firstStage.id,
          status: ApplicationStatus.ACTIVE,
        },
      });

      // Record first stage history
      await tx.candidateStageHistory.create({
        data: {
          applicationId: application.id,
          stageId: firstStage.id,
        },
      });

      return application;
    });
    return this.getDetail(created.id, orgId);
  }

  async getKanbanBoard(hiringPlanId: string, orgId?: string) {
    // P0-04: Verify ownership
    if (orgId) {
      const plan = await this.prisma.hiringPlan.findFirst({
        where: { id: hiringPlanId, orgId },
      });
      if (!plan) throw new NotFoundException('Hiring plan not found');
    }

    const stages = await this.prisma.pipelineStage.findMany({
      where: { hiringPlanId },
      orderBy: { stageOrder: 'asc' },
      include: {
        applications: {
          where: { status: ApplicationStatus.ACTIVE },
          include: {
            candidate: {
              select: {
                id: true,
                name: true,
                email: true,
                currentRole: true,
                currentCompany: true,
                experienceYears: true,
              },
            },
          },
        },
        _count: { select: { applications: true } },
      },
    });

    // Enrich each stage with metrics
    return stages.map((stage) => {
      const candidates = stage.applications.map((app) => {
        const daysInStage = Math.floor(
          (Date.now() - new Date(app.stageEnteredAt).getTime()) /
            (1000 * 60 * 60 * 24),
        );
        return {
          applicationId: app.id,
          candidateId: app.candidate.id,
          name: app.candidate.name,
          email: app.candidate.email,
          currentRole: app.candidate.currentRole,
          currentCompany: app.candidate.currentCompany,
          experienceYears: app.candidate.experienceYears
            ? Number(app.candidate.experienceYears)
            : null,
          totalScore: app.totalScore ? Number(app.totalScore) : null,
          aiMatchScore: app.aiMatchScore ? Number(app.aiMatchScore) : null,
          daysInStage,
          stageEnteredAt: app.stageEnteredAt,
        };
      });

      const avgDaysInStage = candidates.length
        ? Math.round(
            candidates.reduce((sum, c) => sum + c.daysInStage, 0) /
              candidates.length,
          )
        : 0;

      return {
        id: stage.id,
        name: stage.name,
        stageType: stage.stageType,
        stageOrder: stage.stageOrder,
        maxDurationDays: stage.maxDurationDays,
        candidateCount: candidates.length,
        avgDaysInStage,
        candidates,
      };
    });
  }

  async moveCandidate(applicationId: string, dto: MoveCandidateDto, orgId?: string) {
    // P0-04: Scope lookup through hiring plan org
    const application = await this.prisma.candidateApplication.findFirst({
      where: {
        id: applicationId,
        ...(orgId ? { hiringPlan: { orgId } } : {}),
      },
      include: {
        currentStage: true,
        candidate: { select: { id: true, name: true, email: true } },
        hiringPlan: {
          select: {
            id: true,
            orgId: true,
            title: true,
            designation: true,
            organization: { select: { name: true } },
          },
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
    });

    if (!application) throw new NotFoundException('Application not found');
    if (application.status !== ApplicationStatus.ACTIVE) {
      throw new BadRequestException('Can only move active applications');
    }

    // Validate target stage is in the same hiring plan or mandate
    const targetStage = await this.prisma.pipelineStage.findUnique({
      where: { id: dto.targetStageId },
    });
    if (!targetStage) {
      throw new BadRequestException('Target stage not found');
    }

    const isValidHiringPlan =
      application.hiringPlanId &&
      targetStage.hiringPlanId === application.hiringPlanId;
    const isValidMandate =
      application.mandateId && targetStage.mandateId === application.mandateId;

    if (!isValidHiringPlan && !isValidMandate) {
      throw new BadRequestException(
        'Invalid target stage for this application',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      // Checked in the write, so two people moving the same candidate can't both succeed
      const { count } = await tx.candidateApplication.updateMany({
        where: {
          id: applicationId,
          status: ApplicationStatus.ACTIVE,
          currentStageId: application.currentStageId,
        },
        data: {
          currentStageId: dto.targetStageId,
          stageEnteredAt: new Date(),
        },
      });
      if (count !== 1) throw new ConflictException(CHANGED_MEANWHILE);

      // Close current stage history
      if (application.currentStageId) {
        await tx.candidateStageHistory.updateMany({
          where: {
            applicationId,
            stageId: application.currentStageId,
            exitedAt: null,
          },
          data: { exitedAt: new Date(), outcome: 'PASSED' },
        });
      }

      // Create new stage history
      await tx.candidateStageHistory.create({
        data: {
          applicationId,
          stageId: dto.targetStageId,
        },
      });

      if (application.referralId) {
        await this.syncReferral(
          tx,
          application.referralId,
          referralStatusForStage(targetStage),
          { activatedAt: new Date() },
        );
      }
    });
    const updated = await this.getDetail(applicationId, orgId);

    if (application.currentStageId !== dto.targetStageId) {
      const roleTitle =
        application.mandate?.title ||
        application.hiringPlan?.designation ||
        application.hiringPlan?.title ||
        'your applied role';
      const orgName = publicApplicationEmployerName(application, 'the hiring team');
      this.notifyCandidateApplicationUpdate(application, {
        orgId,
        type: 'PIPELINE_STAGE_MOVED',
        title: `Moved to ${targetStage.name}: ${roleTitle}`,
        body: `Your application for ${roleTitle} at ${orgName} has moved to the ${targetStage.name} stage.`,
      });
    }

    return updated;
  }

  /** What a scout's referral becomes when its application gets this status, if it changes. */
  private referralStatusAfter(
    status: ApplicationStatus,
    application: {
      status: ApplicationStatus;
      currentStage?: { stageOrder: number; stageType: string } | null;
    },
  ): ReferralStatus | null {
    if (status === ApplicationStatus.SELECTED) return ReferralStatus.SELECTED;
    if (status === ApplicationStatus.REJECTED) return ReferralStatus.REJECTED;
    if (application.status !== ApplicationStatus.SELECTED) return null;
    if (status === ApplicationStatus.WITHDRAWN) return ReferralStatus.WITHDRAWN;
    // Back in progress. The last stage counts as selected, so show the one before it
    const stage = application.currentStage;
    const fromStage = stage ? referralStatusForStage(stage) : ReferralStatus.ACTIVATED;
    return fromStage === ReferralStatus.SELECTED ? ReferralStatus.INTERVIEW : fromStage;
  }

  /** Updates the scout's referral and its reward together with the application. */
  private async syncReferral(
    tx: Prisma.TransactionClient,
    referralId: string,
    status: ReferralStatus,
    extra: Prisma.ReferralUpdateInput = {},
  ): Promise<void> {
    const before = await tx.referral.findUnique({
      where: { id: referralId },
      select: { status: true },
    });
    if (!before) return;
    if (isHiredStatus(before.status) && !isHiredStatus(status)) {
      const reversed = await reverseRewardForDeselection(tx, referralId);
      if (reversed) {
        this.logger.log(`Reward for referral ${referralId} is no longer due: moved to ${status}`);
      }
    }
    await tx.referral.update({ where: { id: referralId }, data: { status, ...extra } });
    if (status === ReferralStatus.SELECTED) {
      await this.rewardsService.triggerRewardEligibility(referralId, tx);
    }
  }

  async updateStatus(applicationId: string, dto: UpdateApplicationStatusDto, orgId?: string) {
    // P0-04: Scope lookup through hiring plan org
    const application = await this.prisma.candidateApplication.findFirst({
      where: {
        id: applicationId,
        ...(orgId ? { hiringPlan: { orgId } } : {}),
      },
      include: {
        candidate: { select: { id: true, name: true, email: true } },
        currentStage: { select: { stageOrder: true, stageType: true } },
        hiringPlan: {
          select: {
            id: true,
            orgId: true,
            title: true,
            designation: true,
            organization: { select: { name: true } },
          },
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
    });
    if (!application) throw new NotFoundException('Application not found');
    const wasSelected = application.status === ApplicationStatus.SELECTED;

    await this.prisma.$transaction(async (tx) => {
      const updateData: Prisma.CandidateApplicationUpdateManyMutationInput = {
        status: dto.status,
        // Reopened, so it no longer has an end date
        ...(dto.status === ApplicationStatus.ACTIVE || dto.status === ApplicationStatus.ON_HOLD
          ? { completedAt: null }
          : {}),
      };

      if (dto.status === ApplicationStatus.REJECTED) {
        updateData.rejectionReason = dto.reason || null;
        updateData.completedAt = new Date();

        // Close current stage history as REJECTED
        if (application.currentStageId) {
          await tx.candidateStageHistory.updateMany({
            where: {
              applicationId,
              stageId: application.currentStageId,
              exitedAt: null,
            },
            data: { exitedAt: new Date(), outcome: 'REJECTED' },
          });
        }
      }

      if (dto.status === ApplicationStatus.SELECTED) {
        updateData.selectionNotes = dto.reason || null;
        updateData.completedAt = new Date();

        // Increment filledRoles on the hiring plan, once per selection
        if (!wasSelected) {
          await tx.hiringPlan.update({
            where: { id: application.hiringPlanId },
            data: { filledRoles: { increment: 1 } },
          });
        }

        // Close current stage history as PASSED
        if (application.currentStageId) {
          await tx.candidateStageHistory.updateMany({
            where: {
              applicationId,
              stageId: application.currentStageId,
              exitedAt: null,
            },
            data: { exitedAt: new Date(), outcome: 'PASSED' },
          });
        }
      }

      // Checked in the write, so two people deciding on the same candidate can't both succeed
      const { count } = await tx.candidateApplication.updateMany({
        where: { id: applicationId, status: application.status },
        data: updateData,
      });
      if (count !== 1) throw new ConflictException(CHANGED_MEANWHILE);

      const referralStatus = this.referralStatusAfter(dto.status, application);
      if (application.referralId && referralStatus) {
        await this.syncReferral(tx, application.referralId, referralStatus);
      }
    });
    const result = await this.getDetail(applicationId, orgId);

    const roleTitle =
      application.mandate?.title ||
      application.hiringPlan?.designation ||
      application.hiringPlan?.title ||
      'the role';
    const orgName = publicApplicationEmployerName(application, 'the hiring team');

    if (dto.status === ApplicationStatus.REJECTED) {
      this.notifyCandidateApplicationUpdate(application, {
        orgId,
        type: 'DECISION_REJECTED',
        title: `Application Update: ${roleTitle}`,
        body: `${orgName} is not moving forward with your application for ${roleTitle} at this time.`,
      });
    } else if (dto.status === ApplicationStatus.SELECTED) {
      this.notifyCandidateApplicationUpdate(application, {
        orgId,
        type: 'DECISION_SELECTED',
        title: `Congratulations! Selected for ${roleTitle}`,
        body: `${orgName} has selected you for ${roleTitle}. Visit your Candidate Portal for next steps.`,
      });
    }

    return result;
  }

  async getDetail(applicationId: string, orgId?: string) {
    // P0-04: Scope through hiring plan org to prevent cross-tenant access
    const app = await this.prisma.candidateApplication.findFirst({
      where: {
        id: applicationId,
        ...(orgId ? { hiringPlan: { orgId } } : {}),
      },
      include: {
        candidate: true,
        candidateProfile: {
          select: {
            id: true,
            resumeUrl: true,
            currentDesignation: true,
            currentCompany: true,
            experienceYears: true,
            education: true,
            currentCtc: true,
            expectedCtc: true,
            noticePeriodDays: true,
          },
        },
        mandate: { select: { id: true, title: true } },
        hiringPlan: {
          select: {
            id: true,
            title: true,
            department: true,
            designation: true,
          },
        },
        currentStage: { select: { id: true, name: true, stageType: true } },
        stageHistory: {
          include: {
            stage: { select: { id: true, name: true, stageType: true } },
          },
          orderBy: { enteredAt: 'asc' },
        },
        offer: { select: { id: true, status: true } },
        decision: {
          select: {
            id: true,
            decision: true,
            offerCtc: true,
            offerDesignation: true,
            joiningDate: true,
          },
        },
      },
    });
    if (!app) throw new NotFoundException('Application not found');

    // Backfill missing candidate background fields from linked CandidateProfile
    const cp = app.candidateProfile;
    const candidateObj = app.candidate as any;
    if (!candidateObj.resumeUrl && cp?.resumeUrl) {
      candidateObj.resumeUrl = cp.resumeUrl;
    }
    if (!candidateObj.currentRole && cp?.currentDesignation) {
      candidateObj.currentRole = cp.currentDesignation;
    }
    if (!candidateObj.currentCompany && cp?.currentCompany) {
      candidateObj.currentCompany = cp.currentCompany;
    }
    if (
      (candidateObj.experienceYears === null ||
        candidateObj.experienceYears === undefined) &&
      cp?.experienceYears !== null &&
      cp?.experienceYears !== undefined
    ) {
      candidateObj.experienceYears = cp.experienceYears;
    }
    if (!candidateObj.education && cp?.education) {
      const formattedEducation = formatEducationSummary(cp.education);
      if (formattedEducation) {
        candidateObj.education = formattedEducation;
      }
    }
    if (
      (candidateObj.expectedCtc === null ||
        candidateObj.expectedCtc === undefined) &&
      cp?.expectedCtc !== null &&
      cp?.expectedCtc !== undefined
    ) {
      candidateObj.expectedCtc = cp.expectedCtc;
    }
    if (
      (candidateObj.currentCtc === null ||
        candidateObj.currentCtc === undefined) &&
      cp?.currentCtc !== null &&
      cp?.currentCtc !== undefined
    ) {
      candidateObj.currentCtc = cp.currentCtc;
    }
    if (
      (candidateObj.noticePeriodDays === null ||
        candidateObj.noticePeriodDays === undefined) &&
      cp?.noticePeriodDays !== null &&
      cp?.noticePeriodDays !== undefined
    ) {
      candidateObj.noticePeriodDays = cp.noticePeriodDays;
    }

    return withCurrentJobTitle(app);
  }

  async getPipelineStats(hiringPlanId: string, orgId?: string) {
    // P0-04: Verify ownership
    if (orgId) {
      const plan = await this.prisma.hiringPlan.findFirst({
        where: { id: hiringPlanId, orgId },
      });
      if (!plan) throw new NotFoundException('Hiring plan not found');
    }

    const [totalActive, totalSelected, totalRejected, stages] =
      await Promise.all([
        this.prisma.candidateApplication.count({
          where: { hiringPlanId, status: ApplicationStatus.ACTIVE },
        }),
        this.prisma.candidateApplication.count({
          where: { hiringPlanId, status: ApplicationStatus.SELECTED },
        }),
        this.prisma.candidateApplication.count({
          where: { hiringPlanId, status: ApplicationStatus.REJECTED },
        }),
        this.prisma.pipelineStage.findMany({
          where: { hiringPlanId },
          orderBy: { stageOrder: 'asc' },
          select: {
            id: true,
            name: true,
            _count: {
              select: {
                applications: { where: { status: ApplicationStatus.ACTIVE } },
              },
            },
          },
        }),
      ]);

    const total = totalActive + totalSelected + totalRejected;

    return {
      totalCandidates: total,
      activeCandidates: totalActive,
      selected: totalSelected,
      rejected: totalRejected,
      rejectionRate: total > 0 ? Math.round((totalRejected / total) * 100) : 0,
      perStage: stages.map((s) => ({
        id: s.id,
        name: s.name,
        count: s._count.applications,
      })),
    };
  }

  async generateInterviewQuestions(appId: string, orgId?: string) {
    // P0-04: Scope through hiring plan org
    const app = await this.prisma.candidateApplication.findFirst({
      where: {
        id: appId,
        ...(orgId ? { hiringPlan: { orgId } } : {}),
      },
      include: {
        candidate: true,
        candidateProfile: {
          select: {
            skills: true,
            currentDesignation: true,
            currentCompany: true,
            experienceYears: true,
            headline: true,
          },
        },
        mandate: {
          select: {
            title: true,
            department: true,
            mandatorySkills: true,
            requiredExperience: true,
            description: true,
          },
        },
        hiringPlan: {
          include: {
            jobDescriptions: {
              where: { status: 'PUBLISHED' },
              take: 1,
            },
          },
        },
        currentStage: true,
      },
    });

    if (!app) {
      throw new NotFoundException('Application not found');
    }

    const candidateName = app.candidate.name;
    const roleTitle = (app as any).mandate?.title || app.hiringPlan.title;
    const department =
      (app as any).mandate?.department || app.hiringPlan.department;
    const currentRole =
      app.candidate.currentRole ||
      (app as any).candidateProfile?.currentDesignation ||
      'Software Professional';
    const currentCompany =
      app.candidate.currentCompany ||
      (app as any).candidateProfile?.currentCompany ||
      'Previous Organization';
    const expYears =
      app.candidate.experienceYears ||
      (app as any).candidateProfile?.experienceYears ||
      '3-5';
    const stageName = app.currentStage?.name || 'Technical Round';
    const stageType = app.currentStage?.stageType || 'TECHNICAL';
    const matchSummary = app.aiMatchSummary || '';
    const candidateSkills = Array.isArray((app as any).candidateProfile?.skills)
      ? (app as any).candidateProfile.skills.slice(0, 12).join(', ')
      : '';
    const roleSkills = Array.isArray((app as any).mandate?.mandatorySkills)
      ? (app as any).mandate.mandatorySkills.slice(0, 12).join(', ')
      : '';

    const buildPrompt = (
      maxSummaryChars: number,
    ) => `You are a Principal Technical Interviewer and Hiring Lead.
Role: ${roleTitle} (${department})
Required Skills: ${roleSkills || 'Core engineering & problem solving'}
Candidate: ${candidateName}
Current Role: ${currentRole} at ${currentCompany} (${expYears} years experience)
Candidate Skills: ${candidateSkills || 'See role context'}
Interview Stage: ${stageName} (${stageType})
AI Match Summary: ${matchSummary.slice(0, Math.min(MAX_SOURCE_CHARS, maxSummaryChars))}

Generate exactly 5 highly relevant, role-specific interview questions for this specific round.
3 questions should test technical/architectural depth and hands-on decision making based on their background and any skill gaps vs the role.
2 questions should test behavioral competencies, conflict resolution, or team leadership.

Return a JSON array of 5 objects strictly matching this structure:
[
  {
    "id": 1,
    "category": "Architecture & System Design",
    "question": "...",
    "rationale": "Why this question tests their specific background against the role",
    "idealAnswerRubric": "Key indicators of a strong answer",
    "redFlags": "Warning signs or unacceptable responses"
  }
]`;

    try {
      const { text } = await generateWithFailover(
        {
          agentName: 'applications.interview_questions',
          orgId: app.hiringPlan.orgId,
          prompt: buildPrompt(MAX_SOURCE_CHARS),
          output: 'array',
          accept: (questions) =>
            questions.length > 0 &&
            questions.every((q: any) => typeof q?.question === 'string'),
          temperature: 0.6,
          models: ['fast', 'override'],
          timeoutMs: 12_000,
          // The frontend's proxy gives up after 30s.
          deadlineMs: 24_000,
          groq: { prompt: buildPrompt, maxOutputTokens: 2_500 },
        },
        { config: this.config, aiCost: this.aiCost },
      );
      return {
        // The frontend shows this as "QuestEdge AI", whichever provider answered.
        source: 'gemini-ai',
        candidateName,
        roleTitle,
        stageName,
        questions: JSON.parse(text),
      };
    } catch (err: any) {
      this.logger.warn(err?.message || String(err));
    }

    // Role-tailored intelligent fallback
    const fallbackQuestions = [
      {
        id: 1,
        category: 'Core Technical Execution',
        question: `Given your ${expYears} years in ${currentRole}, how have you approached designing scalable backend services when facing sudden throughput spikes?`,
        rationale: `Validates real-world architectural experience matching the requirements for ${roleTitle}.`,
        idealAnswerRubric: 'Discusses caching (Redis), asynchronous queues, DB connection pooling, rate limiting, and observability.',
        redFlags: 'Generic high-level answers without explaining trade-offs or personal contribution.',
      },
      {
        id: 2,
        category: 'System Reliability & Failure Recovery',
        question: `Can you walk me through the most critical production incident you resolved at ${currentCompany}? What was the root cause and post-mortem fix?`,
        rationale: `Assesses troubleshooting methodology and ownership under pressure for ${department}.`,
        idealAnswerRubric: 'Clear timeline, systematic telemetry analysis, blameless RCA, and automated preventive tests.',
        redFlags: 'Blaming others, lack of telemetry understanding, or no preventive safeguards implemented.',
      },
      {
        id: 3,
        category: 'Cross-functional Alignment',
        question: `Describe a situation where product priorities conflicted with engineering quality or technical debt. How did you negotiate the trade-off?`,
        rationale: `Assesses stakeholder management and pragmatic technical decision making.`,
        idealAnswerRubric: 'Quantified technical debt impact, proposed incremental refactoring alongside roadmap milestones.',
        redFlags: 'Dogmatic resistance to business deadlines or total disregard for maintainability.',
      },
      {
        id: 4,
        category: 'Code Quality & Mentorship',
        question: `How do you structure code reviews and enforce architectural consistency within your team? What is your standard for approving a PR?`,
        rationale: `Measures seniority level and impact on team productivity for ${roleTitle}.`,
        idealAnswerRubric: 'Automated linter/CI checks first, focus on business logic, security edge-cases, and constructive feedback.',
        redFlags: 'Nitpicking formatting in manual reviews or rubber-stamping PRs without scrutiny.',
      },
      {
        id: 5,
        category: 'Domain & Problem Solving',
        question: `If you joined ${department} tomorrow, how would you evaluate our current data pipeline and identify the biggest 90-day win?`,
        rationale: `Tests strategic onboarding mindset and immediate value creation potential.`,
        idealAnswerRubric: 'Listens to team pain points, maps customer latency hot spots, focuses on quick measurable improvements.',
        redFlags: 'Assuming complete rewrite without understanding existing constraints and customer needs.',
      },
    ];

    return {
      source: 'curated-evaluator',
      candidateName,
      roleTitle,
      stageName,
      questions: fallbackQuestions,
    };
  }
}

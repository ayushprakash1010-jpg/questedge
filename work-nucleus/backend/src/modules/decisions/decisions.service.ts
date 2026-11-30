import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import {
  MakeDecisionDto,
  UpdateCommunicationDto,
} from './dto/make-decision.dto';
import { DecisionType, ApplicationStatus, Prisma } from '@prisma/client';
import { AiCostService } from '../ai-cost/ai-cost.service';
import { AuditService } from '../audit/audit.service';
import { RewardsService } from '../rewards/rewards.service';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class DecisionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly aiCost?: AiCostService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly rewardsService?: RewardsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private normalizeRoleTitle(raw?: string | null): string | undefined {
    const trimmed = raw?.trim();
    if (!trimmed) return undefined;
    // Title-case only when user typed all-lowercase (preserves explicit casing like "iOS" or "UI/UX")
    if (trimmed === trimmed.toLowerCase()) {
      return trimmed.replace(/\b\w/g, (ch) => ch.toUpperCase());
    }
    return trimmed;
  }

  async makeDecision(
    applicationId: string,
    userId: string,
    dto: MakeDecisionDto,
    orgId?: string,
  ) {
    const application = await this.prisma.candidateApplication.findFirst({
      where: {
        id: applicationId,
        ...(orgId ? { hiringPlan: { orgId } } : {}),
      },
      include: {
        candidate: true,
        hiringPlan: {
          select: {
            id: true,
            title: true,
            designation: true,
            department: true,
            orgId: true,
            organization: { select: { name: true } },
          },
        },
        mandate: {
          select: {
            id: true,
            title: true,
            department: true,
            orgId: true,
            organization: { select: { name: true } },
          },
        },
        decision: true,
      },
    });

    if (!application) throw new NotFoundException('Application not found');
    if (application.decision)
      throw new ConflictException('Decision already made for this application');

    const newStatus =
      dto.decision === DecisionType.SELECTED
        ? ApplicationStatus.SELECTED
        : ApplicationStatus.REJECTED;

    // Create decision and update application in transaction
    const decision = await this.prisma.$transaction(async (tx) => {
      const created = await tx.selectionDecision.create({
        data: {
          applicationId,
          decision: dto.decision,
          decidedById: userId,
          decisionNotes: dto.decisionNotes,
          offerCtc: dto.offerCtc ? new Prisma.Decimal(dto.offerCtc) : undefined,
          offerDesignation: dto.offerDesignation,
          joiningDate: dto.joiningDate ? new Date(dto.joiningDate) : undefined,
        },
      });

      // Update application status
      await tx.candidateApplication.update({
        where: { id: applicationId },
        data: {
          status: newStatus,
          completedAt: new Date(),
          ...(dto.decision === DecisionType.REJECTED
            ? { rejectionReason: dto.decisionNotes }
            : { selectionNotes: dto.decisionNotes }),
        },
      });

      // Close current stage history
      if (application.currentStageId) {
        await tx.candidateStageHistory.updateMany({
          where: {
            applicationId,
            stageId: application.currentStageId,
            exitedAt: null,
          },
          data: {
            exitedAt: new Date(),
            outcome:
              dto.decision === DecisionType.SELECTED ? 'PASSED' : 'REJECTED',
          },
        });
      }

      // If selected, increment filledRoles
      if (dto.decision === DecisionType.SELECTED) {
        await tx.hiringPlan.update({
          where: { id: application.hiringPlanId },
          data: { filledRoles: { increment: 1 } },
        });
      }

      // Sync linked Referral status when a selection decision is made
      if (application.referralId) {
        await tx.referral.update({
          where: { id: application.referralId },
          data: {
            status:
              dto.decision === DecisionType.SELECTED ? 'SELECTED' : 'REJECTED',
          },
        });
      }

      return created;
    });

    if (dto.decision === DecisionType.SELECTED && application.referralId) {
      await this.rewardsService
        ?.triggerRewardEligibility(application.referralId)
        .catch(() => {});
    }

    // Draft communication via AI (non-blocking)
    this.draftCommunication(decision.id, application, dto).catch(() => {});

    await this.audit?.logSafe({
      orgId: application.hiringPlan?.orgId || orgId,
      userId,
      action: 'DECISION_MADE',
      entityType: 'SELECTION_DECISION',
      entityId: decision.id,
      changes: { applicationId, decision: dto.decision },
    });

    return this.getDecision(applicationId, orgId);
  }

  private async draftCommunication(
    decisionId: string,
    application: any,
    dto: MakeDecisionDto,
  ) {
    const companyName =
      application.mandate?.organization?.name ||
      application.hiringPlan?.organization?.name ||
      'our company';
    const departmentName =
      application.mandate?.department ||
      application.hiringPlan?.department ||
      undefined;
    const roleLabel =
      this.normalizeRoleTitle(dto.offerDesignation) ||
      this.normalizeRoleTitle(application.mandate?.title) ||
      this.normalizeRoleTitle(application.hiringPlan?.designation) ||
      this.normalizeRoleTitle(application.hiringPlan?.title) ||
      'the position';

    const resolvedOrgId =
      application.mandate?.orgId || application.hiringPlan?.orgId;
    const candidateName = application.candidate?.name || 'Candidate';
    const candidateFirst = candidateName.split(' ')[0];
    const formattedCtc =
      dto.offerCtc && Number(dto.offerCtc) > 0
        ? `INR ${Number(dto.offerCtc).toLocaleString('en-IN')}`
        : undefined;
    const formattedJoiningDate = dto.joiningDate
      ? new Date(dto.joiningDate).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : undefined;

    const payload: any = {
      candidateName,
      role: roleLabel,
      companyName,
      ...(departmentName && departmentName !== companyName ? { department: departmentName } : {}),
      decision: dto.decision,
      tone: dto.decision === DecisionType.SELECTED ? 'congratulatory' : 'courteous',
      ...(dto.decision === DecisionType.SELECTED
        ? {
            offerDetails: {
              ...(formattedCtc ? { annualCtc: formattedCtc } : {}),
              ...(formattedJoiningDate ? { joiningDate: formattedJoiningDate } : {}),
            },
          }
        : {}),
    };

    const fallbackDraft =
      dto.decision === DecisionType.SELECTED
        ? {
            subject: `Offer of Employment: ${roleLabel} at ${companyName}`,
            body: `Dear ${candidateName},\n\nCongratulations! Following your interviews for the ${roleLabel} position${departmentName ? ` in our ${departmentName} team` : ''}, we are thrilled to offer you this role at ${companyName}.\n\n${formattedCtc ? `Proposed Annual CTC: ₹${Number(dto.offerCtc).toLocaleString('en-IN')}\n` : ''}${formattedJoiningDate ? `Proposed Joining Date: ${formattedJoiningDate}\n` : ''}\nPlease review the details above and reply to this email with your confirmation. Our team will also share your formal offer letter shortly.\n\nWelcome aboard!\n\nBest regards,\n${companyName} Hiring Team`,
          }
        : {
            subject: `Update on your application for ${roleLabel} at ${companyName}`,
            body: `Dear ${candidateName},\n\nThank you for taking the time to interview for the ${roleLabel} position at ${companyName}. After careful review with our hiring team, we will not be moving forward at this stage.\n\nWe sincerely appreciate your interest in ${companyName} and wish you every success ahead.\n\nBest regards,\n${companyName} Hiring Team`,
          };

    const candidateModels = [
      'gemini-flash-lite-latest',
      this.config.get<string>('GEMINI_MODEL'),
      'gemini-flash-latest',
    ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);

    const rawKey = this.config.get<string>('GEMINI_API_KEY');
    const trimmedKey = rawKey ? rawKey.trim() : null;
    let draft: { subject: string; body: string } | null = null;

    if (trimmedKey) {
      const { GoogleGenAI } = require('@google/genai');
      const ai = new GoogleGenAI({ apiKey: trimmedKey });
      const prompt = [
        'Draft a concise, professional candidate decision email based ONLY on the JSON context below.',
        'Strict rules:',
        `- Always refer to the employer using "companyName" (${companyName}); NEVER substitute "department" (${departmentName || 'none'}) as the company name.`,
        `- Sign off as "${companyName} Hiring Team".`,
        '- Mention the offered/interviewed role cleanly once without repeating slight variations of the title.',
        '- If decision is "SELECTED": maintain a warm, celebratory, professional tone. Do NOT include any interview criticism, weaknesses, or reservations. Include annualCtc and joiningDate only if present in context.',
        '- If decision is "REJECTED": maintain a respectful, empathetic tone. Do NOT invent specific technical weaknesses or feedback.',
        'Return JSON strictly with "subject" and "body" string fields.',
        `Context: ${JSON.stringify(payload)}`,
      ].join('\n');

      for (const model of candidateModels.slice(0, 2)) {
        const startedAtMs = Date.now();
        try {
          let timer: NodeJS.Timeout | undefined;
          const response: any = await Promise.race([
            ai.models.generateContent({
              model,
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              config: { responseMimeType: 'application/json', temperature: 0.4 },
            }),
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error(`Gemini timeout on ${model} after 10s`)),
                10_000,
              );
            }),
          ]).finally(() => {
            if (timer) clearTimeout(timer);
          });

          await this.aiCost?.logGeminiCall({
            orgId: resolvedOrgId,
            agentName: 'decisions.draft_communication',
            modelUsed: model,
            startedAtMs,
            response,
          });

          const parsed = JSON.parse(
            (response.text || '{}')
              .replace(/```json/gi, '')
              .replace(/```/g, '')
              .trim(),
          );
          if (parsed?.subject && parsed?.body) {
            draft = parsed;
            break;
          }
        } catch (err) {
          await this.aiCost?.logGeminiCall({
            orgId: resolvedOrgId,
            agentName: 'decisions.draft_communication',
            modelUsed: model,
            startedAtMs,
            error: err,
          });
        }
      }
    }

    await this.prisma.selectionDecision
      .update({
        where: { id: decisionId },
        data: { communicationDraft: (draft ?? fallbackDraft) as any },
      })
      .catch(() => {});
  }

  async approveDecision(applicationId: string, userId: string, orgId?: string) {
    const decision = await this.prisma.selectionDecision.findFirst({
      where: {
        applicationId,
        ...(orgId ? { application: { hiringPlan: { orgId } } } : {}),
      },
      include: {
        application: {
          select: { hiringPlan: { select: { orgId: true } } },
        },
      },
    });
    if (!decision) throw new NotFoundException('Decision not found');
    if (decision.approvedById)
      throw new BadRequestException('Decision already approved');

    const updated = await this.prisma.selectionDecision.update({
      where: { id: decision.id },
      data: { approvedById: userId, approvedAt: new Date() },
      include: {
        decidedBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
    });

    await this.audit?.logSafe({
      orgId: orgId || decision.application?.hiringPlan?.orgId,
      userId,
      action: 'DECISION_APPROVED',
      entityType: 'SELECTION_DECISION',
      entityId: decision.id,
      changes: { applicationId },
    });

    return updated;
  }

  async updateCommunication(
    applicationId: string,
    dto: UpdateCommunicationDto,
    orgId?: string,
  ) {
    const decision = await this.prisma.selectionDecision.findFirst({
      where: {
        applicationId,
        ...(orgId ? { application: { hiringPlan: { orgId } } } : {}),
      },
    });
    if (!decision) throw new NotFoundException('Decision not found');

    return this.prisma.selectionDecision.update({
      where: { id: decision.id },
      data: { communicationDraft: { subject: dto.subject, body: dto.body } },
    });
  }

  async markCommunicationSent(applicationId: string, orgId?: string) {
    const decision = await this.prisma.selectionDecision.findFirst({
      where: {
        applicationId,
        ...(orgId ? { application: { hiringPlan: { orgId } } } : {}),
      },
      include: {
        application: {
          select: {
            id: true,
            candidateId: true,
            candidateProfileId: true,
            candidate: { select: { id: true, name: true, email: true } },
            hiringPlan: {
              select: {
                orgId: true,
                title: true,
                designation: true,
                organization: { select: { name: true } },
              },
            },
            mandate: {
              select: {
                orgId: true,
                title: true,
                organization: { select: { name: true } },
              },
            },
          },
        },
      },
    });
    if (!decision) throw new NotFoundException('Decision not found');

    const resolvedOrgId = orgId || decision.application?.hiringPlan?.orgId;
    if (resolvedOrgId) {
      const orgSettings = await this.prisma.orgSettings.findUnique({
        where: { orgId: resolvedOrgId },
      });
      if (
        (orgSettings?.settings as any)?.approvalWorkflowEnabled === true &&
        !decision.approvedById
      ) {
        throw new BadRequestException(
          'Decision approval by ADMIN or HR is required before sending communication (OrgSettings approval workflow enabled).',
        );
      }
    }

    const updated = await this.prisma.selectionDecision.update({
      where: { id: decision.id },
      data: { communicationSent: true, communicationSentAt: new Date() },
    });

    const app = decision.application;
    const recipientEmail = app?.candidate?.email;
    const recipientId = app?.candidateProfileId || app?.candidateId;
    if (this.notifications && resolvedOrgId && recipientId && recipientEmail) {
      const roleTitle =
        app?.mandate?.title ||
        app?.hiringPlan?.designation ||
        app?.hiringPlan?.title ||
        'the position';
      const orgName =
        app?.mandate?.organization?.name ||
        app?.hiringPlan?.organization?.name ||
        'the hiring team';
      const draft = (decision.communicationDraft as any) || {};
      const title =
        draft.subject ||
        (decision.decision === DecisionType.SELECTED
          ? `Congratulations! Selected for ${roleTitle}`
          : `Application Update: ${roleTitle}`);
      const body =
        draft.body ||
        (decision.decision === DecisionType.SELECTED
          ? `You have been selected for ${roleTitle} at ${orgName}.`
          : `Thank you for interviewing for ${roleTitle} at ${orgName}.`);

      Promise.resolve(
        this.notifications.create({
          userId: recipientId,
          orgId: resolvedOrgId,
          type: 'DECISION_COMMUNICATION',
          title,
          body,
          entityType: 'APPLICATION',
          entityId: app.id,
          actionUrl: '/candidate/applications',
          toEmail: recipientEmail,
        }),
      ).catch(() => null);
    }

    return updated;
  }

  async getDecision(applicationId: string, orgId?: string) {
    const decision = await this.prisma.selectionDecision.findFirst({
      where: {
        applicationId,
        ...(orgId ? { application: { hiringPlan: { orgId } } } : {}),
      },
      include: {
        decidedBy: { select: { id: true, name: true, email: true } },
        approvedBy: { select: { id: true, name: true } },
        application: {
          include: {
            candidate: { select: { id: true, name: true, email: true } },
            hiringPlan: {
              select: { id: true, orgId: true, title: true, designation: true },
            },
          },
        },
      },
    });
    if (!decision)
      throw new NotFoundException('No decision found for this application');

    const resolvedOrgId = orgId || decision.application?.hiringPlan?.orgId;
    const orgSettings = resolvedOrgId
      ? await this.prisma.orgSettings.findUnique({
          where: { orgId: resolvedOrgId },
        })
      : null;
    const approvalWorkflowEnabled = Boolean(
      (orgSettings?.settings as any)?.approvalWorkflowEnabled,
    );

    return {
      ...decision,
      approvalWorkflowEnabled,
      approvalRequired: approvalWorkflowEnabled && !decision.approvedById,
    };
  }

  async getTimeline(applicationId: string, orgId?: string) {
    const application = await this.prisma.candidateApplication.findFirst({
      where: {
        id: applicationId,
        ...(orgId ? { hiringPlan: { orgId } } : {}),
      },
      include: {
        candidate: { select: { name: true } },
        hiringPlan: { select: { title: true } },
        stageHistory: {
          include: { stage: { select: { name: true, stageType: true } } },
          orderBy: { enteredAt: 'asc' },
        },
        feedbacks: {
          where: { isSubmitted: true },
          include: {
            interviewer: { select: { name: true } },
            stage: { select: { name: true } },
          },
          orderBy: { submittedAt: 'asc' },
        },
        decision: {
          include: {
            decidedBy: { select: { name: true } },
          },
        },
      },
    });

    if (!application) throw new NotFoundException('Application not found');

    const events: any[] = [];

    // Application event
    events.push({
      type: 'application',
      date: application.appliedAt,
      title: 'Application Submitted',
      description: `Applied for ${application.hiringPlan.title}`,
    });

    // Stage transitions
    for (const sh of application.stageHistory) {
      events.push({
        type: 'stage_enter',
        date: sh.enteredAt,
        title: `Entered ${sh.stage.name}`,
        description: sh.stage.stageType,
        color: 'blue',
      });
      if (sh.exitedAt) {
        events.push({
          type: 'stage_exit',
          date: sh.exitedAt,
          title: `Completed ${sh.stage.name}`,
          description: sh.outcome || '',
          color:
            sh.outcome === 'PASSED'
              ? 'green'
              : sh.outcome === 'REJECTED'
                ? 'red'
                : 'slate',
        });
      }
    }

    // Feedback events
    for (const fb of application.feedbacks) {
      events.push({
        type: 'feedback',
        date: fb.submittedAt,
        title: `Feedback by ${fb.interviewer.name}`,
        description: `${fb.stage.name} — ${fb.recommendation}`,
        color: 'indigo',
      });
    }

    // Decision
    if (application.decision) {
      events.push({
        type: 'decision',
        date: application.decision.createdAt,
        title:
          application.decision.decision === 'SELECTED'
            ? 'Selected'
            : 'Rejected',
        description: `By ${application.decision.decidedBy.name}`,
        color: application.decision.decision === 'SELECTED' ? 'green' : 'red',
      });

      if (application.decision.communicationSentAt) {
        events.push({
          type: 'communication',
          date: application.decision.communicationSentAt,
          title: 'Communication Sent',
          description: '',
          color: 'green',
        });
      }
    }

    // Sort by date
    events.sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );

    const totalDays = Math.ceil(
      (Date.now() - new Date(application.appliedAt).getTime()) /
        (1000 * 60 * 60 * 24),
    );

    return { candidateName: application.candidate.name, totalDays, events };
  }

  async getDecisionsForPlan(hiringPlanId: string, orgId?: string) {
    return this.prisma.selectionDecision.findMany({
      where: {
        application: {
          hiringPlanId,
          ...(orgId ? { hiringPlan: { orgId } } : {}),
        },
      },
      include: {
        application: {
          include: {
            candidate: { select: { id: true, name: true, email: true } },
          },
        },
        decidedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}

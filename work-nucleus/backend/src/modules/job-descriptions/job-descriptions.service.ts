import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { GenerateJdDto } from './dto/generate-jd.dto';
import { UpdateJdDto } from './dto/update-jd.dto';
import { JdStatus } from '@prisma/client';
import { AiCostService } from '../ai-cost/ai-cost.service';
import { serializePublicOrganization } from '../../common/organization-profile';

@Injectable()
export class JobDescriptionsService {
  private readonly logger = new Logger(JobDescriptionsService.name);
  private readonly aiServiceUrl: string;
  private readonly internalApiKey: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly aiCost?: AiCostService,
  ) {
    this.aiServiceUrl = this.config.get<string>(
      'AI_SERVICE_URL',
      'http://localhost:8000',
    );
    this.internalApiKey = this.config.get<string>(
      'INTERNAL_API_KEY',
      'dev-internal-key',
    );
  }

  async generate(
    orgId: string,
    hiringPlanId: string,
    userId: string,
    dto: GenerateJdDto,
  ) {
    // Fetch the hiring plan with all details
    const plan = await this.prisma.hiringPlan.findFirst({
      where: { id: hiringPlanId, orgId },
      include: {
        skills: { include: { skill: true } },
        hiringManager: { select: { name: true, email: true } },
        organization: { select: { name: true, industry: true } },
      },
    });

    if (!plan) throw new NotFoundException('Hiring plan not found');

    // Determine next version number
    const latestVersion = await this.prisma.jobDescription.findFirst({
      where: { hiringPlanId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const nextVersion = (latestVersion?.version ?? 0) + 1;

    // Call the Python AI service
    const aiPayload = {
      hiringPlan: {
        title: plan.title,
        industry: plan.industry,
        department: plan.department,
        designation: plan.designation,
        quarter: plan.quarter,
        year: plan.year,
        totalRoles: plan.totalRoles,
        budgetMin: Number(plan.budgetMin),
        budgetMax: Number(plan.budgetMax),
        currency: plan.currency,
        benefits: plan.benefits,
        reportingManagerName: plan.reportingManagerName,
        hodName: plan.hodName,
        teamSize: plan.teamSize,
        teamLevels: plan.teamLevels,
        organizationName: plan.organization?.name,
        organizationDescription:
          (plan.organization as any)?.description ?? undefined,
        organizationWebsite:
          (plan.organization as any)?.website ?? undefined,
      },
      skills: plan.skills.map((s) => ({
        name: s.skill.name,
        category: s.skill.category,
        priority: s.priority,
        minProficiency: s.minProficiency,
      })),
      additionalContext: dto.additionalContext || null,
    };

    let aiResponse: any;
    let aiAttempted = false;
    let startedAtMs = 0;
    const model =
      this.config.get<string>('GEMINI_MODEL') || 'gemini-flash-latest';
    const orgProfile = serializePublicOrganization(plan.organization as any);
    const structuredFallback = {
      content: {
        title: plan.designation || plan.title,
        summary: `We are seeking a ${plan.designation || plan.title} to join the ${plan.department} team at ${plan.organization?.name || 'our company'}.`,
        responsibilities: [
          `Lead core deliverables and initiatives within the ${plan.department} function.`,
          `Collaborate with cross-functional stakeholders and report to ${plan.reportingManagerName || 'the hiring manager'}.`,
        ],
        qualifications: {
          required: plan.skills.map(
            (s) => `${s.skill.name} (minimum proficiency ${s.minProficiency}/5)`,
          ),
          preferred: [],
        },
        aboutCompany:
          orgProfile?.description ||
          `${plan.organization?.name || 'Our organization'} operates in the ${plan.industry} industry.`,
        workMode: 'Hybrid',
      },
      fitmentMapping: {
        role: plan.title,
        designation: plan.designation,
        ctcRange: {
          min: Number(plan.budgetMin),
          max: Number(plan.budgetMax),
          currency: plan.currency,
        },
        reportingTo: plan.reportingManagerName,
        hod: plan.hodName,
        teamSize: plan.teamSize,
        teamLevels: plan.teamLevels,
        industry: plan.industry,
      },
      evaluationParameters: {
        technicalSkills: plan.skills.map((s) => ({
          name: s.skill.name,
          proficiencyExpected: s.minProficiency,
          assessmentCriteria: `Demonstrated practical proficiency in ${s.skill.name}`,
        })),
        leadershipSkills: [],
        behaviouralSkills: [],
      },
    };

    try {
      const rawKey = this.config.get<string>('GEMINI_API_KEY');
      const trimmedKey = rawKey ? rawKey.trim() : null;
      if (!trimmedKey) {
        aiResponse = structuredFallback;
      } else {
        const { GoogleGenAI } = require('@google/genai');
        const ai = new GoogleGenAI({ apiKey: trimmedKey });
        aiAttempted = true;
        startedAtMs = Date.now();
        const response = await ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Generate a structured Job Description JSON based on this context: ${JSON.stringify(aiPayload)}. Output JSON with keys: "content" ({ title, summary, responsibilities[], qualifications: { required[], preferred[] }, aboutCompany, workMode }), "fitmentMapping", "evaluationParameters".`,
                },
              ],
            },
          ],
          config: { responseMimeType: 'application/json', temperature: 0.3 },
        });
        await this.aiCost?.logGeminiCall({
          orgId,
          agentName: 'jd.generate',
          modelUsed: model,
          startedAtMs,
          response,
        });
        aiResponse = JSON.parse(
          (response.text || '{}')
            .replace(/```json/g, '')
            .replace(/```/g, '')
            .trim(),
        );
      }
    } catch (err: any) {
      if (aiAttempted) {
        await this.aiCost?.logGeminiCall({
          orgId,
          agentName: 'jd.generate',
          modelUsed: model,
          startedAtMs,
          error: err,
        });
      }
      this.logger.error(`AI generation failed: ${err.message}`);
      aiResponse = structuredFallback;
    }

    const normalizedContent =
      typeof aiResponse?.content === 'string'
        ? {
            ...structuredFallback.content,
            summary: aiResponse.content.replace(/<[^>]+>/g, ' ').trim(),
          }
        : {
            ...structuredFallback.content,
            ...(aiResponse?.content || {}),
          };

    const jd = await this.prisma.jobDescription.create({
      data: {
        hiringPlanId,
        version: nextVersion,
        content: normalizedContent,
        fitmentMapping:
          aiResponse?.fitmentMapping && typeof aiResponse.fitmentMapping === 'object'
            ? aiResponse.fitmentMapping
            : structuredFallback.fitmentMapping,
        evaluationParameters:
          aiResponse?.evaluationParameters &&
          typeof aiResponse.evaluationParameters === 'object'
            ? aiResponse.evaluationParameters
            : structuredFallback.evaluationParameters,
        generatedByAi: true,
        aiPromptUsed: dto.additionalContext || null,
        status: JdStatus.DRAFT,
        createdById: userId,
      },
      include: {
        createdBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
    });

    return jd;
  }

  async findLatest(hiringPlanId: string, orgId?: string) {
    if (orgId) {
      const plan = await this.prisma.hiringPlan.findFirst({
        where: { id: hiringPlanId, orgId },
      });
      if (!plan) throw new NotFoundException('Hiring plan not found');
    }

    // Prefer approved, otherwise latest by version
    const approved = await this.prisma.jobDescription.findFirst({
      where: { hiringPlanId, status: JdStatus.APPROVED },
      orderBy: { version: 'desc' },
      include: {
        createdBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
    });

    if (approved) return approved;

    const latest = await this.prisma.jobDescription.findFirst({
      where: { hiringPlanId },
      orderBy: { version: 'desc' },
      include: {
        createdBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
    });

    return latest;
  }

  async findOne(id: string, orgId?: string) {
    const jd = await this.prisma.jobDescription.findFirst({
      where: {
        id,
        ...(orgId ? { hiringPlan: { orgId } } : {}),
      },
      include: {
        createdBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
    });
    if (!jd) throw new NotFoundException('Job description not found');
    return jd;
  }

  async update(id: string, dto: UpdateJdDto, orgId?: string) {
    const jd = await this.findOne(id, orgId);

    if (jd.status === JdStatus.APPROVED || jd.status === JdStatus.PUBLISHED) {
      throw new BadRequestException(
        'Cannot edit an approved or published JD. Create a new version instead.',
      );
    }

    return this.prisma.jobDescription.update({
      where: { id },
      data: {
        ...(dto.content && { content: dto.content }),
        ...(dto.fitmentMapping && { fitmentMapping: dto.fitmentMapping }),
        ...(dto.evaluationParameters && {
          evaluationParameters: dto.evaluationParameters,
        }),
        generatedByAi: false,
      },
      include: {
        createdBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
    });
  }

  async approve(id: string, userId: string, orgId?: string) {
    const jd = await this.findOne(id, orgId);

    if (
      jd.status !== JdStatus.DRAFT &&
      jd.status !== JdStatus.PENDING_APPROVAL
    ) {
      throw new BadRequestException(
        'Only DRAFT or PENDING_APPROVAL JDs can be approved',
      );
    }

    return this.prisma.jobDescription.update({
      where: { id },
      data: {
        status: JdStatus.APPROVED,
        approvedById: userId,
        approvedAt: new Date(),
      },
      include: {
        createdBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
    });
  }

  async listVersions(hiringPlanId: string, orgId?: string) {
    if (orgId) {
      const plan = await this.prisma.hiringPlan.findFirst({
        where: { id: hiringPlanId, orgId },
      });
      if (!plan) throw new NotFoundException('Hiring plan not found');
    }

    return this.prisma.jobDescription.findMany({
      where: { hiringPlanId },
      orderBy: { version: 'desc' },
      include: {
        createdBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
    });
  }
}

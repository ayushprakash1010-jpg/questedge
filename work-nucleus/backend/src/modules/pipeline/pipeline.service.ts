import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateStageDto } from './dto/create-stage.dto';
import { UpdateStageDto } from './dto/update-stage.dto';
import { ReorderStagesDto } from './dto/reorder-stages.dto';
import { StageType } from '@prisma/client';

@Injectable()
export class PipelineService {
  constructor(private readonly prisma: PrismaService) {}

  async createStage(hiringPlanId: string, dto: CreateStageDto, orgId?: string) {
    const plan = await this.prisma.hiringPlan.findFirst({
      where: orgId ? { id: hiringPlanId, orgId } : { id: hiringPlanId },
      select: { id: true, orgId: true },
    });
    if (!plan) throw new NotFoundException('Hiring plan not found');

    const resolvedOrgId = orgId || plan.orgId;
    if (resolvedOrgId) {
      const orgSettings = await this.prisma.orgSettings.findUnique({
        where: { orgId: resolvedOrgId },
      });
      const maxRounds = Number(
        (orgSettings?.settings as any)?.maxInterviewRounds ?? 0,
      );
      if (maxRounds > 0) {
        const existingCount = await this.prisma.pipelineStage.count({
          where: { hiringPlanId },
        });
        if (existingCount >= maxRounds) {
          throw new BadRequestException(
            `Maximum interview rounds (${maxRounds}) configured in organization settings has been reached.`,
          );
        }
      }
    }

    const { interviewers, skillsToEvaluate, ...stageData } = dto;
    await this.assertInterviewersInOrg(interviewers, resolvedOrgId);

    // Get the next order position
    const maxOrder = await this.prisma.pipelineStage.findFirst({
      where: { hiringPlanId },
      orderBy: { stageOrder: 'desc' },
      select: { stageOrder: true },
    });

    const stageId = await this.prisma.$transaction(async (tx) => {
      const stage = await tx.pipelineStage.create({
        data: {
          ...stageData,
          hiringPlanId,
          stageOrder: (maxOrder?.stageOrder ?? 0) + 1,
          skillsToEvaluate: skillsToEvaluate || [],
        },
      });

      if (interviewers?.length) {
        await tx.pipelineStageInterviewer.createMany({
          data: interviewers.map((i) => ({
            stageId: stage.id,
            userId: i.userId,
            isMandatory: i.isMandatory ?? false,
          })),
        });
      }

      return stage.id;
    });
    // Read after the transaction: until it ends, the new stage is only visible inside it
    return this.getStageById(stageId, orgId);
  }

  async getStages(hiringPlanId: string, orgId?: string) {
    if (orgId) {
      const plan = await this.prisma.hiringPlan.findFirst({
        where: { id: hiringPlanId, orgId },
      });
      if (!plan) throw new NotFoundException('Hiring plan not found');
    }

    return this.prisma.pipelineStage.findMany({
      where: { hiringPlanId },
      orderBy: { stageOrder: 'asc' },
      include: {
        interviewers: {
          include: {
            user: { select: { id: true, name: true, email: true, role: true } },
          },
        },
        _count: {
          select: { applications: true },
        },
      },
    });
  }

  async getStageById(id: string, orgId?: string) {
    const stage = await this.prisma.pipelineStage.findFirst({
      where: {
        id,
        ...(orgId ? { hiringPlan: { orgId } } : {}),
      },
      include: {
        interviewers: {
          include: {
            user: { select: { id: true, name: true, email: true, role: true } },
          },
        },
      },
    });
    if (!stage) throw new NotFoundException('Stage not found');
    return stage;
  }

  async updateStage(id: string, dto: UpdateStageDto, orgId?: string) {
    await this.getStageById(id, orgId);
    const { interviewers, skillsToEvaluate, ...stageData } = dto;
    await this.assertInterviewersInOrg(interviewers, orgId);

    await this.prisma.$transaction(async (tx) => {
      await tx.pipelineStage.update({
        where: { id },
        data: {
          ...stageData,
          ...(skillsToEvaluate !== undefined && { skillsToEvaluate }),
        },
      });

      if (interviewers !== undefined) {
        await tx.pipelineStageInterviewer.deleteMany({
          where: { stageId: id },
        });
        if (interviewers.length) {
          await tx.pipelineStageInterviewer.createMany({
            data: interviewers.map((i) => ({
              stageId: id,
              userId: i.userId,
              isMandatory: i.isMandatory ?? false,
            })),
          });
        }
      }
    });
    return this.getStageById(id, orgId);
  }

  async deleteStage(id: string, orgId?: string) {
    await this.getStageById(id, orgId);

    // Check if any active candidates are in this stage
    const activeCount = await this.prisma.candidateApplication.count({
      where: { currentStageId: id, status: 'ACTIVE' },
    });

    if (activeCount > 0) {
      throw new BadRequestException(
        `Cannot delete stage with ${activeCount} active candidate(s). Move them first.`,
      );
    }

    await this.prisma.pipelineStage.delete({ where: { id } });
    return { deleted: true };
  }

  async reorderStages(hiringPlanId: string, dto: ReorderStagesDto, orgId?: string) {
    if (orgId) {
      const plan = await this.prisma.hiringPlan.findFirst({
        where: { id: hiringPlanId, orgId },
      });
      if (!plan) throw new NotFoundException('Hiring plan not found');
    }

    const stageIds = Array.from(new Set(dto.stageIds));
    const inPlan = await this.prisma.pipelineStage.count({
      where: { id: { in: stageIds }, hiringPlanId },
    });
    if (inPlan !== stageIds.length) {
      throw new NotFoundException('Stage not found in this hiring plan');
    }

    return this.prisma.$transaction(
      dto.stageIds.map((id, index) =>
        this.prisma.pipelineStage.update({
          where: { id },
          data: { stageOrder: index + 1 },
        }),
      ),
    );
  }

  async createDefaultTemplate(hiringPlanId: string, orgId?: string) {
    if (orgId) {
      const plan = await this.prisma.hiringPlan.findFirst({
        where: { id: hiringPlanId, orgId },
      });
      if (!plan) throw new NotFoundException('Hiring plan not found');
    }

    const existing = await this.prisma.pipelineStage.count({
      where: { hiringPlanId },
    });
    if (existing > 0) {
      throw new BadRequestException(
        'Pipeline already has stages. Delete them first to use the default template.',
      );
    }

    const defaults: {
      name: string;
      stageType: StageType;
      maxDurationDays: number;
    }[] = [
      { name: 'Screening', stageType: 'SCREENING', maxDurationDays: 3 },
      { name: 'Technical Round 1', stageType: 'TECHNICAL', maxDurationDays: 5 },
      { name: 'Technical Round 2', stageType: 'TECHNICAL', maxDurationDays: 5 },
      { name: 'HR Round', stageType: 'HR', maxDurationDays: 3 },
      { name: 'Leadership', stageType: 'LEADERSHIP', maxDurationDays: 5 },
      { name: 'Offer', stageType: 'OFFER', maxDurationDays: 7 },
    ];

    await this.prisma.pipelineStage.createMany({
      data: defaults.map((d, i) => ({
        hiringPlanId,
        name: d.name,
        stageType: d.stageType,
        stageOrder: i + 1,
        maxDurationDays: d.maxDurationDays,
        skillsToEvaluate: [],
      })),
    });

    return this.getStages(hiringPlanId, orgId);
  }

  private async assertInterviewersInOrg(
    interviewers: { userId: string }[] | undefined,
    orgId?: string,
  ) {
    if (!interviewers?.length || !orgId) return;
    const userIds = Array.from(new Set(interviewers.map((i) => i.userId)));
    const inOrg = await this.prisma.user.count({
      where: { id: { in: userIds }, orgId },
    });
    if (inOrg !== userIds.length) {
      throw new NotFoundException('Interviewer not found in organization');
    }
  }
}

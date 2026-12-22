import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { FileUploadService } from '../file-upload/file-upload.service';
import { JobQueueService } from '../job-queue/job-queue.service';
import { EmailService } from '../comms/email.service';
import { SubmitApplicationDto } from './dto/submit-application.dto';
import { CandidateSource } from '@prisma/client';
import {
  PUBLIC_ORG_SELECT,
  serializePublicOrganization,
} from '../../common/organization-profile';
import {
  appendApplicationAttributionNote,
  buildCandidateBackgroundPatch,
  mapUtmToCandidateSource,
} from '../../common/candidate-profile.util';

@Injectable()
export class PublicApplyService {
  private readonly logger = new Logger(PublicApplyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fileUpload: FileUploadService,
    private readonly queue: JobQueueService,
    @Optional() private readonly emailService?: EmailService,
  ) {}

  async getJobBySlug(slug: string) {
    const publishing = await this.prisma.jobPublishing.findUnique({
      where: { publicSlug: slug },
      include: {
        jobDescription: true,
        hiringPlan: {
          include: {
            organization: { select: PUBLIC_ORG_SELECT },
            skills: { include: { skill: true } },
          },
        },
      },
    });

    if (!publishing || publishing.status !== 'PUBLISHED') {
      throw new NotFoundException('Job listing not found or no longer active');
    }

    const jd = publishing.jobDescription;
    const plan = publishing.hiringPlan;
    const content = jd.content as Record<string, unknown>;
    const organizationProfile = serializePublicOrganization(plan.organization);

    return {
      slug: publishing.publicSlug,
      organization: plan.organization.name,
      organizationProfile,
      title: content.title || plan.title,
      department: plan.department,
      designation: plan.designation,
      summary: content.summary,
      responsibilities: content.responsibilities,
      qualifications: content.qualifications,
      workMode: content.workMode,
      aboutCompany: content.aboutCompany || plan.organization.description || '',
      skills: plan.skills.map((s) => ({
        name: s.skill.name,
        category: s.skill.category,
        priority: s.priority,
      })),
    };
  }

  async submitApplication(
    slug: string,
    dto: SubmitApplicationDto,
    file?: Express.Multer.File,
  ) {
    if (dto.website && dto.website.trim().length > 0) {
      this.logger.debug('Ignored public-apply submission (honeypot filled)');
      return {
        message: 'Application submitted successfully',
        applicationId: '',
      };
    }

    if (!file) {
      throw new BadRequestException('Resume file is required');
    }

    const publishing = await this.prisma.jobPublishing.findUnique({
      where: { publicSlug: slug },
      include: {
        hiringPlan: {
          include: {
            organization: { select: { name: true } },
            pipelineStages: { orderBy: { stageOrder: 'asc' }, take: 1 },
          },
        },
      },
    });

    if (!publishing || publishing.status !== 'PUBLISHED') {
      throw new NotFoundException('Job listing not found or no longer active');
    }

    const { orgId, hiringPlanId } = publishing;
    const email = dto.email.trim().toLowerCase();
    const name = dto.name.trim();

    const submittedBackground = buildCandidateBackgroundPatch({}, dto);
    const attributionNotes = appendApplicationAttributionNote(
      null,
      {
        source: dto.utmSource,
        medium: dto.utmMedium,
        campaign: dto.utmCampaign,
        linkedinUrl: dto.linkedinUrl,
      },
      null,
      { mandateId: `hp_${hiringPlanId}` },
    );
    const mappedSource = mapUtmToCandidateSource(dto.utmSource);

    // Find or create candidate (case-insensitive per org + email)
    let candidate = await this.prisma.candidate.findFirst({
      where: {
        orgId,
        email: { equals: email, mode: 'insensitive' },
      },
    });

    if (candidate) {
      // Check duplicate application
      const existingApp = await this.prisma.candidateApplication.findUnique({
        where: {
          candidateId_hiringPlanId: {
            candidateId: candidate.id,
            hiringPlanId,
          },
        },
      });
      if (existingApp) {
        throw new ConflictException(
          'You have already applied to this position',
        );
      }
    } else {
      candidate = await this.prisma.candidate.create({
        data: {
          orgId,
          name,
          email,
          phone: dto.phone || null,
          source: CandidateSource[mappedSource],
          ...(attributionNotes ? { notes: attributionNotes } : {}),
          ...submittedBackground,
        },
      });
    }

    // Upload resume
    const resumeKey = await this.fileUpload.uploadResume(file, candidate.id);
    const mergedNotes = appendApplicationAttributionNote(
      candidate.notes,
      {
        source: dto.utmSource,
        medium: dto.utmMedium,
        campaign: dto.utmCampaign,
        linkedinUrl: dto.linkedinUrl,
      },
      null,
      { mandateId: `hp_${hiringPlanId}` },
    );
    await this.prisma.candidate.update({
      where: { id: candidate.id },
      data: {
        resumeUrl: resumeKey,
        ...(dto.phone?.trim() && !candidate.phone
          ? { phone: dto.phone.trim() }
          : {}),
        ...(mergedNotes && mergedNotes !== candidate.notes
          ? { notes: mergedNotes }
          : {}),
        ...buildCandidateBackgroundPatch(candidate, dto),
      },
    });

    // Get first pipeline stage
    const firstStage = publishing.hiringPlan.pipelineStages[0] || null;

    // Create application
    let application: any;
    try {
      application = await this.prisma.candidateApplication.create({
        data: {
          candidateId: candidate.id,
          hiringPlanId,
          currentStageId: firstStage?.id || null,
          coverLetter: dto.coverLetter || null,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new ConflictException(
          'You have already applied to this position',
        );
      }
      throw err;
    }

    // Create initial stage history
    if (firstStage) {
      await this.prisma.candidateStageHistory.create({
        data: {
          applicationId: application.id,
          stageId: firstStage.id,
        },
      });
    }

    // Enqueue AI resume scoring job (processed by nightly worker or individually)
    await this.queue
      .enqueue('resume-score-one', {
        applicationId: application.id,
        candidateId: candidate.id,
        hiringPlanId,
        candidateName: name,
        resumeKey,
      })
      .catch((err) =>
        this.logger.warn(`Failed to enqueue resume scoring: ${err.message}`),
      );

    void this.emailService
      ?.sendApplicationConfirmation?.({
        toEmail: email,
        candidateName: name,
        companyName:
          (publishing.hiringPlan as any)?.organization?.name ||
          'the hiring team',
        mandateTitle: publishing.hiringPlan.title || 'this role',
      })
      ?.catch((err) =>
        this.logger.warn(
          `Failed to send public application confirmation email: ${err?.message || err}`,
        ),
      );

    return {
      message: 'Application submitted successfully',
      applicationId: application.id,
    };
  }
}

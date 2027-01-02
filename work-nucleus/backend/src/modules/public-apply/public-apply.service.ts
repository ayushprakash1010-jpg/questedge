import { randomUUID } from 'crypto';
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { sameEmail } from '../../common/account-email';
import { FileUploadService } from '../file-upload/file-upload.service';
import { JobQueueService } from '../job-queue/job-queue.service';
import { EmailService } from '../comms/email.service';
import { SubmitApplicationDto } from './dto/submit-application.dto';
import { CandidateSource, HiringPlanStatus, Prisma } from '@prisma/client';
import {
  PUBLIC_ORG_SELECT,
  serializePublicOrganization,
} from '../../common/organization-profile';
import { newGuestConfirmation } from '../../common/guest-application';
import { saveApplication } from '../../common/save-application';
import {
  appendApplicationAttributionNote,
  buildCandidateBackgroundPatch,
  mapUtmToCandidateSource,
} from '../../common/candidate-profile.util';

/** Plans with no public job page: cancelled ones, and cancelled ones reopened as a draft. */
const HIDDEN_PLANS: HiringPlanStatus[] = [
  HiringPlanStatus.CANCELLED,
  HiringPlanStatus.DRAFT,
];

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

    if (
      !publishing ||
      publishing.status !== 'PUBLISHED' ||
      HIDDEN_PLANS.includes(publishing.hiringPlan.status)
    ) {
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

    if (
      !publishing ||
      publishing.status !== 'PUBLISHED' ||
      HIDDEN_PLANS.includes(publishing.hiringPlan.status)
    ) {
      throw new NotFoundException('Job listing not found or no longer active');
    }

    const { orgId, hiringPlanId } = publishing;
    const email = dto.email.trim().toLowerCase();
    const name = dto.name.trim();

    // Case-insensitive per org + email
    const existing = await this.prisma.candidate.findFirst({
      where: {
        orgId,
        email: sameEmail(email),
      },
    });

    if (existing) {
      const existingApp = await this.prisma.candidateApplication.findUnique({
        where: {
          candidateId_hiringPlanId: {
            candidateId: existing.id,
            hiringPlanId,
          },
        },
      });
      if (existingApp && existingApp.status !== 'WITHDRAWN') {
        throw new ConflictException(
          'You have already applied to this position',
        );
      }
    }

    // Anyone can type any email here. If it has an account, the application stays off it, and off
    // the resume already on file, until the owner of the email opens the link we send them.
    const account = await this.prisma.candidateProfile.findFirst({
      where: { email: sameEmail(email) },
      select: { id: true },
    });
    const confirmation = account ? newGuestConfirmation(account.id) : null;
    const holdResume = Boolean(confirmation && existing?.resumeUrl);

    const candidateId = existing?.id ?? randomUUID();
    const resumeKey = await this.fileUpload.uploadResume(file, candidateId);
    const notes = appendApplicationAttributionNote(
      existing?.notes ?? null,
      {
        source: dto.utmSource,
        medium: dto.utmMedium,
        campaign: dto.utmCampaign,
        linkedinUrl: dto.linkedinUrl,
      },
      holdResume
        ? 'Sent a new resume. It replaces the one on file once they confirm their email.'
        : null,
      { mandateId: `hp_${hiringPlanId}` },
    );
    const firstStage = publishing.hiringPlan.pipelineStages[0] || null;
    const details = {
      ...(holdResume ? {} : { resumeUrl: resumeKey }),
      ...(dto.phone?.trim() && !existing?.phone ? { phone: dto.phone.trim() } : {}),
      ...(notes && notes !== existing?.notes ? { notes } : {}),
      ...buildCandidateBackgroundPatch(existing ?? {}, dto),
    };

    const application = await this.prisma
      .$transaction(async (tx: Prisma.TransactionClient) => {
        if (existing) {
          await tx.candidate.update({ where: { id: candidateId }, data: details });
        } else {
          await tx.candidate.create({
            data: {
              id: candidateId,
              orgId,
              name,
              email,
              source: CandidateSource[mapUtmToCandidateSource(dto.utmSource)],
              ...details,
            },
          });
        }
        return saveApplication(tx, {
          candidateId,
          hiringPlanId,
          currentStageId: firstStage?.id || null,
          sourceType: 'DIRECT_APPLICATION',
          coverLetter: dto.coverLetter || null,
          ...confirmation?.fields,
          ...(holdResume ? { guestResumeUrl: resumeKey } : {}),
        });
      })
      .catch(async (err: any) => {
        // Nothing was saved, so don't leave the resume behind in storage
        await this.fileUpload.deleteFile(resumeKey).catch(() => undefined);
        if (err?.code === 'P2002') {
          throw new ConflictException('You have already applied to this position');
        }
        throw err;
      });

    // Enqueue AI resume scoring job (processed by nightly worker or individually)
    await this.queue
      .enqueue('resume-score-one', {
        applicationId: application.id,
        candidateId,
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
        confirmToken: confirmation?.token,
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

import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JoiningStatus, OfferStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import {
  CANDIDATE_CONTACT_SELECT,
  candidateContactEmail,
} from '../../common/candidate-email';
import {
  joiningEmployerName,
  OFFER_EMPLOYER_SELECT,
  offerEmployerName,
} from '../../common/employer-snapshot';
import { joiningFolders } from '../../common/joining-files';
import { MANDATE_PUBLIC_EMPLOYER_SELECT } from '../../common/organization-profile';
import { PrismaService } from '../../prisma/prisma.service';
import { maskEmail } from '../email/brevo-transport.util';
import { EmailService } from '../email/email.service';
import {
  FileUploadService,
  PRIVATE_DOCUMENT_URL_SECONDS,
} from '../file-upload/file-upload.service';
import { JobQueueService } from '../job-queue/job-queue.service';
import { CreateChecklistDto } from './dto/checklist.dto';
import {
  ReviewDocumentDto,
  SubmitDocumentDto,
} from './dto/submit-document.dto';

const QUEUE = 'joining.auto-create';

const DEFAULT_CHECKLIST_ITEMS = [
  {
    key: 'pan',
    label: 'PAN card',
    required: true,
    owner: 'CANDIDATE',
    docTypes: ['application/pdf', 'image/png', 'image/jpeg'],
  },
  {
    key: 'aadhaar',
    label: 'Aadhaar',
    required: true,
    owner: 'CANDIDATE',
    docTypes: ['application/pdf', 'image/png', 'image/jpeg'],
  },
  {
    key: 'bank_proof',
    label: 'Bank account proof',
    required: true,
    owner: 'CANDIDATE',
    docTypes: ['application/pdf', 'image/png'],
  },
  {
    key: 'last_payslip',
    label: 'Last 3 payslips',
    required: true,
    owner: 'CANDIDATE',
    docTypes: ['application/pdf'],
  },
  {
    key: 'experience_letter',
    label: 'Experience letter',
    required: true,
    owner: 'CANDIDATE',
    docTypes: ['application/pdf'],
  },
  {
    key: 'education_certificate',
    label: 'Education certificate',
    required: true,
    owner: 'CANDIDATE',
    docTypes: ['application/pdf'],
  },
  {
    key: 'photo',
    label: 'Passport photo',
    required: true,
    owner: 'CANDIDATE',
    docTypes: ['image/png', 'image/jpeg'],
  },
  {
    key: 'offer_signed',
    label: 'Signed offer letter (system)',
    required: true,
    owner: 'HR',
  },
];

@Injectable()
export class JoiningService implements OnModuleInit {
  private readonly logger = new Logger(JoiningService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: JobQueueService,
    @Optional() private readonly fileUpload?: FileUploadService,
    @Optional() private readonly email?: EmailService,
  ) {}

  async onModuleInit() {
    await this.queue.ensureQueue(QUEUE);
    await this.queue.registerWorker<{ offerId: string }>(
      QUEUE,
      async (jobs) => {
        for (const job of jobs) {
          try {
            await this.autoCreateForOffer(job.data.offerId);
          } catch (err) {
            this.logger.error(
              `Auto-create joining failed for offer ${job.data.offerId}: ${err}`,
            );
            throw err;
          }
        }
      },
      { pollingIntervalSeconds: 15 },
    );
  }

  // ── Checklist CRUD ────────────────────────────────────────────

  async createChecklist(orgId: string, dto: CreateChecklistDto) {
    if (dto.isDefault) {
      await this.prisma.joiningChecklist.updateMany({
        where: { orgId, isDefault: true },
        data: { isDefault: false },
      });
    }
    return this.prisma.joiningChecklist.create({
      data: {
        orgId,
        name: dto.name,
        items: dto.items as any,
        isDefault: dto.isDefault ?? false,
      },
    });
  }

  async listChecklists(orgId: string) {
    return this.prisma.joiningChecklist.findMany({
      where: { orgId },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
  }

  async ensureDefaultChecklist(orgId: string) {
    const existing = await this.prisma.joiningChecklist.findFirst({
      where: { orgId, isDefault: true },
    });
    if (existing) return existing;
    return this.prisma.joiningChecklist.create({
      data: {
        orgId,
        name: 'Default Onboarding Checklist',
        items: DEFAULT_CHECKLIST_ITEMS as any,
        isDefault: true,
      },
    });
  }

  // ── Auto-create on offer accepted ─────────────────────────────

  async enqueueAutoCreate(offerId: string) {
    await this.queue.enqueue(QUEUE, { offerId });
  }

  async autoCreateForOffer(offerId: string) {
    const offer = await this.prisma.offer.findUnique({
      where: { id: offerId },
      include: {
        joining: true,
        organization: OFFER_EMPLOYER_SELECT.organization,
        application: OFFER_EMPLOYER_SELECT.application,
      },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    if (offer.status !== OfferStatus.ACCEPTED) {
      this.logger.debug(
        `Skipping auto-create: offer ${offerId} status=${offer.status}`,
      );
      return null;
    }
    if (offer.joining) return offer.joining;

    const checklist = await this.ensureDefaultChecklist(offer.orgId);
    const joinDate = new Date();
    joinDate.setDate(joinDate.getDate() + 30);

    return this.prisma.candidateJoining.create({
      data: {
        offerId: offer.id,
        checklistId: checklist.id,
        joinDate,
        status: JoiningStatus.IN_PROGRESS,
        candidateToken: randomBytes(24).toString('hex'),
        employerDisplayName: offerEmployerName(offer),
        submissions: {
          offer_signed: {
            status: 'COMPLETED',
            reviewStatus: 'APPROVED',
            completedAt: (offer.acceptedAt ?? new Date()).toISOString(),
          },
        } as any,
      },
    });
  }

  // ── HR-facing ─────────────────────────────────────────────────

  async listForOrg(orgId: string) {
    return this.prisma.candidateJoining.findMany({
      where: { offer: { orgId } },
      include: {
        offer: {
          include: {
            application: {
              include: {
                candidate: { select: { id: true, name: true, email: true } },
              },
            },
          },
        },
        checklist: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOneForOrg(orgId: string, joiningId: string) {
    const j = await this.prisma.candidateJoining.findFirst({
      where: { id: joiningId, offer: { orgId } },
      include: {
        offer: {
          include: {
            application: {
              include: {
                candidate: true,
                mandate: { select: { title: true } },
                hiringPlan: { select: { designation: true } },
              },
            },
          },
        },
        checklist: true,
        buddy: { select: { id: true, name: true, email: true } },
        reportingManager: { select: { id: true, name: true, email: true } },
      },
    });
    if (!j) throw new NotFoundException('Joining record not found');
    return j;
  }

  async findByCandidateApp(orgId: string, applicationId: string) {
    const include = {
      checklist: true,
      offer: {
        include: {
          application: {
            include: {
              candidate: { select: { id: true, name: true, email: true } },
              mandate: { select: { title: true } },
              hiringPlan: {
                select: {
                  id: true,
                  title: true,
                  designation: true,
                  department: true,
                },
              },
            },
          },
        },
      },
    };

    const existing = await this.prisma.candidateJoining.findFirst({
      where: { offer: { orgId, applicationId } },
      include,
    });
    if (existing) return existing;

    const acceptedOffer = await this.prisma.offer.findFirst({
      where: { orgId, applicationId, status: OfferStatus.ACCEPTED },
      select: { id: true },
    });
    if (!acceptedOffer) return null;

    await this.autoCreateForOffer(acceptedOffer.id).catch(() => null);
    return this.prisma.candidateJoining.findFirst({
      where: { offer: { orgId, applicationId } },
      include,
    });
  }

  /**
   * Emails the candidate their private onboarding link. Staff can't see the link itself: whoever
   * has it can submit documents as the candidate.
   */
  async sendLink(orgId: string, joiningId: string) {
    const j = await this.prisma.candidateJoining.findFirst({
      where: { id: joiningId, offer: { orgId } },
      select: {
        candidateToken: true,
        employerDisplayName: true,
        offer: {
          select: {
            ...OFFER_EMPLOYER_SELECT,
            application: {
              select: {
                ...CANDIDATE_CONTACT_SELECT,
                mandate: { select: MANDATE_PUBLIC_EMPLOYER_SELECT },
              },
            },
          },
        },
      },
    });
    if (!j) throw new NotFoundException('Joining record not found');
    const email = candidateContactEmail(j.offer.application);
    if (!email) {
      throw new BadRequestException('This candidate has no email address we can send to');
    }
    const employer = joiningEmployerName(j);
    const sent = await this.email
      ?.sendNotificationEmail(
        email,
        `Your onboarding checklist for ${employer}`,
        `Hi ${j.offer.application.candidate.name}, please upload your joining documents for ${employer} before your joining date. This link is private to you, so please do not forward it.`,
        `/joining/${j.candidateToken}`,
      )
      .catch(() => false);
    if (!sent) {
      throw new ServiceUnavailableException(
        "We couldn't email the onboarding link. Please try again in a few minutes.",
      );
    }
    return { sentTo: maskEmail(email) };
  }

  async setBuddyAndManager(
    orgId: string,
    joiningId: string,
    body: { buddyUserId?: string; reportingMgrId?: string; joinDate?: Date },
  ) {
    await this.findOneForOrg(orgId, joiningId);

    const orgUserRefs: Array<[string, string | undefined]> = [
      ['buddyUserId', body.buddyUserId],
      ['reportingMgrId', body.reportingMgrId],
    ];
    for (const [field, targetUserId] of orgUserRefs) {
      if (targetUserId === undefined) continue;
      const orgUser = targetUserId
        ? await this.prisma.user.findFirst({
            where: { id: targetUserId, orgId, isActive: true },
            select: { id: true },
          })
        : null;
      if (!orgUser) {
        throw new BadRequestException(
          `${field} must reference an active user in the organization`,
        );
      }
    }

    return this.prisma.candidateJoining.update({
      where: { id: joiningId },
      data: {
        ...(body.buddyUserId !== undefined && {
          buddyUserId: body.buddyUserId,
        }),
        ...(body.reportingMgrId !== undefined && {
          reportingMgrId: body.reportingMgrId,
        }),
        ...(body.joinDate && { joinDate: body.joinDate }),
      },
    });
  }

  async reviewItem(orgId: string, joiningId: string, dto: ReviewDocumentDto) {
    const j = await this.findOneForOrg(orgId, joiningId);
    const submissions = (j.submissions as Record<string, any>) ?? {};
    const current = submissions[dto.itemKey];
    if (!current) throw new BadRequestException('Item not yet submitted');
    submissions[dto.itemKey] = {
      ...current,
      reviewStatus: dto.decision,
      reviewedAt: new Date().toISOString(),
      reviewerNotes: dto.notes,
    };
    if (!submissions.offer_signed && j.offer?.status === OfferStatus.ACCEPTED) {
      submissions.offer_signed = {
        status: 'COMPLETED',
        reviewStatus: 'APPROVED',
        completedAt: (j.offer.acceptedAt ?? new Date()).toISOString(),
      };
    }
    const allDone = this.computeAllDone(
      j.checklist.items as any[],
      submissions,
    );
    return this.prisma.candidateJoining.update({
      where: { id: joiningId },
      data: {
        submissions: submissions as any,
        ...(allDone && { status: JoiningStatus.READY_TO_JOIN }),
      },
    });
  }

  // ── Candidate-facing (token) ──────────────────────────────────

  private async findRawByToken(token: string) {
    const j = await this.prisma.candidateJoining.findFirst({
      where: { candidateToken: token },
      include: {
        offer: {
          select: {
            ...OFFER_EMPLOYER_SELECT,
            application: {
              select: {
                candidate: { select: { name: true, email: true } },
                mandate: { select: MANDATE_PUBLIC_EMPLOYER_SELECT },
              },
            },
          },
        },
        checklist: true,
      },
    });
    if (!j) throw new NotFoundException('Joining record not found');
    return j;
  }

  /**
   * The public joining page. Anyone with the link can read this, so it lists the fields the page
   * shows and leaves out HR's own checklist items and staff ids.
   */
  async findByToken(token: string) {
    const j = await this.findRawByToken(token);
    const submissions = (j.submissions as Record<string, any>) ?? {};
    const items = ((j.checklist.items as any[]) ?? []).filter(
      (item) => item.owner === 'CANDIDATE',
    );
    return {
      id: j.id,
      status: j.status,
      joinDate: j.joinDate,
      checklist: {
        items: items.map(({ key, label, required, docTypes, owner }) => ({
          key,
          label,
          required,
          docTypes,
          owner,
        })),
      },
      submissions: Object.fromEntries(
        items
          .filter(({ key }) => submissions[key])
          .map(({ key }) => {
            const { status, submittedAt, reviewStatus, reviewerNotes } = submissions[key];
            return [key, { status, submittedAt, reviewStatus, reviewerNotes }];
          }),
      ),
      offer: {
        organization: { name: joiningEmployerName(j) },
        application: { candidate: j.offer.application.candidate },
      },
    };
  }

  /** `from` is kept with the document as a record of where it was submitted from. */
  async submitDocument(
    token: string,
    dto: SubmitDocumentDto,
    from: { ipAddress?: string; userAgent?: string } = {},
  ) {
    const j = await this.findRawByToken(token);
    const items = (j.checklist.items as any[]) ?? [];
    const item = items.find((i) => i.key === dto.itemKey);
    if (!item) throw new BadRequestException('Unknown checklist item');
    if (item.owner !== 'CANDIDATE')
      throw new BadRequestException('Item is not candidate-owned');

    const cleanFileUrl = (dto.fileUrl || '').trim();
    if (
      !joiningFolders({ id: j.id, candidateToken: token }).some((folder) =>
        cleanFileUrl.startsWith(folder),
      ) ||
      cleanFileUrl.includes('..') ||
      cleanFileUrl.includes('\\') ||
      cleanFileUrl.includes('?') ||
      cleanFileUrl.includes('\0')
    ) {
      throw new BadRequestException(
        'Invalid document key for this joining session.',
      );
    }

    const submissions = (j.submissions as Record<string, any>) ?? {};
    submissions[dto.itemKey] = {
      status: 'SUBMITTED',
      fileUrl: cleanFileUrl,
      submittedAt: new Date().toISOString(),
      submittedIp: from.ipAddress,
      submittedUserAgent: from.userAgent?.slice(0, 500),
      notes: dto.notes,
      reviewStatus: 'PENDING_REVIEW',
    };

    const allSubmitted = items
      .filter((i) => i.owner === 'CANDIDATE' && i.required !== false)
      .every((i) => submissions[i.key]?.status === 'SUBMITTED');

    return this.prisma.candidateJoining.update({
      where: { id: j.id },
      data: {
        submissions: submissions as any,
        ...(allSubmitted &&
          j.status === JoiningStatus.IN_PROGRESS && {
            status: JoiningStatus.DOCUMENTS_PENDING,
          }),
      },
      select: { id: true, status: true },
    });
  }

  private computeAllDone(
    items: any[],
    submissions: Record<string, any>,
  ): boolean {
    return items
      .filter((i) => i.required !== false)
      .every((i) => {
        const s = submissions[i.key];
        if (!s) return false;
        if (i.owner === 'CANDIDATE') return s.reviewStatus === 'APPROVED';
        return s.status === 'COMPLETED' || s.reviewStatus === 'APPROVED';
      });
  }

  async uploadDocument(token: string, file: Express.Multer.File) {
    const { id } = await this.findRawByToken(token);
    if (!this.fileUpload) {
      throw new ServiceUnavailableException('File upload service is not configured');
    }
    const key = await this.fileUpload.uploadOnboardingDoc(file, id);
    return { key, fileUrl: key };
  }

  async getDocumentUrl(orgId: string, joiningId: string, itemKey: string) {
    const rec = await this.findOneForOrg(orgId, joiningId);
    const submissions = (rec.submissions as Record<string, any>) ?? {};
    const fileUrl: string | undefined = submissions[itemKey]?.fileUrl;
    if (!fileUrl || fileUrl.startsWith('pending-upload://')) {
      throw new NotFoundException('No uploaded document found for this item');
    }
    if (/^https?:\/\//i.test(fileUrl)) {
      return { url: fileUrl };
    }
    if (
      !fileUrl.startsWith('joining/') ||
      fileUrl.includes('..') ||
      fileUrl.includes('\\')
    ) {
      throw new BadRequestException('Invalid onboarding document storage key');
    }
    if (!this.fileUpload) {
      throw new ServiceUnavailableException('File storage service is not configured');
    }
    return {
      url: await this.fileUpload.getPresignedUrl(
        fileUrl,
        undefined,
        PRIVATE_DOCUMENT_URL_SECONDS,
      ),
    };
  }
}

import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { OfferStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import {
  isEmployerHidden,
  MANDATE_PUBLIC_EMPLOYER_SELECT,
  PUBLIC_ORG_SELECT,
  publicApplicationEmployerName,
} from '../../common/organization-profile';
import { offerEmployerName } from '../../common/employer-snapshot';
import { withCurrentJobTitle } from '../../common/job-title';
import { checkPublicMandateContent } from '../../common/public-content-guard';
import { PrismaService } from '../../prisma/prisma.service';
import { CompensationService } from '../compensation/compensation.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateOfferDto } from './dto/create-offer.dto';
import {
  assertOfferCanRespond,
  expireOfferIfNeeded,
} from './offer-status.util';
import { OfferApprovalService } from './services/offer-approval.service';

/**
 * Sets the employer name and job title to the ones on the letter, also for offers created before
 * the name was saved, and drops the job data that is only loaded to work them out.
 */
function asOnLetter<T extends { application?: object | null }>(offer: T) {
  return {
    ...offer,
    employerDisplayName: offerEmployerName(offer),
    application: { ...withCurrentJobTitle(offer.application), mandate: undefined } as Omit<
      NonNullable<T['application']>,
      'mandate'
    >,
  };
}

interface JobInternalCodes {
  internalRefCode?: string | null;
  clientCompany?: { internalCode?: string | null } | null;
  partnerAgency?: { internalCode?: string | null } | null;
}

/**
 * The legal employer HR entered for the letter, or undefined to use the job's public name.
 * Only the candidate who gets this offer sees it; the job itself stays masked.
 *
 * The name may be the hidden client's, but it must not contain the codes saved for this job, its
 * client or its agency. Contact names are not checked: a firm can be named after its owner.
 */
function enteredEmployerName(
  value: string | null | undefined,
  job: JobInternalCodes | null,
): string | undefined {
  const name = value?.trim();
  if (!name) return undefined;
  const { blockers } = checkPublicMandateContent({
    hideClientIdentity: false,
    displayCompanyName: name,
    internalRefCode: job?.internalRefCode,
    clientCompany: { internalCode: job?.clientCompany?.internalCode },
    partnerAgency: { internalCode: job?.partnerAgency?.internalCode },
  });
  if (blockers.length > 0) {
    throw new BadRequestException(
      blockers
        .map(({ field, message }) => message.replace(field, 'Legal employer on this letter'))
        .join(' '),
    );
  }
  return name;
}

@Injectable()
export class OffersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly compensation: CompensationService,
    private readonly approval: OfferApprovalService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private async notifyOfferResponse(
    orgId: string,
    offerId: string,
    type: 'OFFER_DECLINED' | 'OFFER_NEGOTIATION',
    title: string,
    body: string,
    email = true,
  ) {
    if (!this.notifications || !this.prisma.user?.findMany) return;
    const admins = await this.prisma.user
      .findMany({
        where: { orgId, isActive: true, role: { in: ['ADMIN', 'HR'] } },
        select: { id: true },
        take: 5,
      })
      .catch(() => []);
    for (const admin of admins || []) {
      Promise.resolve(
        this.notifications.create({
          userId: admin.id,
          orgId,
          type,
          title,
          body,
          entityType: 'OFFER',
          entityId: offerId,
          actionUrl: `/offers/${offerId}`,
          email,
        }),
      ).catch(() => null);
    }
  }

  async create(orgId: string, userId: string, dto: CreateOfferDto) {
    const application = await this.prisma.candidateApplication.findFirst({
      where: { id: dto.applicationId, hiringPlan: { orgId } },
      include: {
        offer: true,
        decision: true,
        mandate: {
          select: {
            ...MANDATE_PUBLIC_EMPLOYER_SELECT,
            internalRefCode: true,
            clientCompany: { select: { ...PUBLIC_ORG_SELECT, internalCode: true } },
            partnerAgency: { select: { name: true, internalCode: true } },
          },
        },
        hiringPlan: { select: { organization: { select: { name: true } } } },
      },
    });
    if (!application) throw new NotFoundException('Application not found');
    if (application.offer)
      throw new BadRequestException(
        'Offer already exists for this application',
      );
    const isSelected =
      application.status === 'SELECTED' ||
      application.decision?.decision === 'SELECTED';
    if (!isSelected) {
      throw new BadRequestException(
        'Cannot create offer: application is not in SELECTED state',
      );
    }
    const enteredEmployer = enteredEmployerName(dto.employerDisplayName, application.mandate);

    const template = await this.prisma.offerTemplate.findFirst({
      where: { id: dto.templateId, orgId, isActive: true },
    });
    if (!template)
      throw new NotFoundException('Active offer template not found');

    let compensationId = dto.compensationId;
    if (!compensationId && dto.compensation) {
      const c = await this.compensation.create(orgId, dto.compensation);
      compensationId = c.id;
    }

    const chain = await this.approval.buildChain(orgId, dto.approverChain);
    const candidateToken = randomBytes(24).toString('hex');

    return this.prisma.offer.create({
      data: {
        orgId,
        applicationId: dto.applicationId,
        templateId: dto.templateId,
        compensationId,
        status: OfferStatus.DRAFT,
        approvalChain: chain as any,
        candidateToken,
        employerDisplayName:
          enteredEmployer ?? publicApplicationEmployerName(application, 'Company'),
        expiresAt: dto.expiresAt,
        createdById: userId,
      },
      include: {
        template: { select: { id: true, name: true, version: true } },
        compensation: true,
        application: {
          include: {
            candidate: { select: { id: true, name: true, email: true } },
          },
        },
        createdBy: { select: { id: true, name: true } },
      },
    });
  }

  async findOne(orgId: string, id: string) {
    const offer = await this.prisma.offer.findFirst({
      where: { id, orgId },
      omit: { acceptedIp: false, acceptedUserAgent: false },
      include: {
        organization: { select: { id: true, name: true } },
        template: true,
        compensation: true,
        application: {
          include: {
            candidate: true,
            mandate: { select: { title: true, ...MANDATE_PUBLIC_EMPLOYER_SELECT } },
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
        signatureRequest: true,
        docVersions: { orderBy: { version: 'desc' } },
        createdBy: { select: { id: true, name: true, email: true } },
        joining: true,
      },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    return asOnLetter(offer);
  }

  /**
   * The public offer page. Anyone with the link can read this, so it lists the fields the page
   * shows. The offer also holds approver comments, HR notes and staff ids: never `include` it.
   */
  async findByToken(token: string) {
    const offer = await this.prisma.offer.findFirst({
      where: { candidateToken: token },
      select: {
        id: true,
        status: true,
        expiresAt: true,
        acceptedAt: true,
        declinedAt: true,
        customBody: true,
        employerDisplayName: true,
        organization: { select: { name: true } },
        compensation: {
          select: {
            fixedAnnual: true,
            variableAnnual: true,
            joiningBonus: true,
            retentionBonus: true,
            currency: true,
          },
        },
        application: {
          select: {
            candidate: { select: { name: true, email: true } },
            mandate: { select: { title: true, ...MANDATE_PUBLIC_EMPLOYER_SELECT } },
            hiringPlan: { select: { designation: true, department: true } },
          },
        },
        signatureRequest: {
          select: { status: true, sentAt: true, signedAt: true },
        },
      },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    const shown = asOnLetter(offer);
    return expireOfferIfNeeded(this.prisma, {
      ...shown,
      organization: { name: shown.employerDisplayName },
    });
  }

  /** Storage key of the latest letter, for the server to sign. Null until one is generated. */
  async findDocumentKeyByToken(token: string): Promise<string | null> {
    const offer = await this.prisma.offer.findFirst({
      where: { candidateToken: token },
      select: { generatedDocUrl: true },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    return offer.generatedDocUrl;
  }

  async list(
    orgId: string,
    opts: { status?: string; page?: number; limit?: number } = {},
  ) {
    const page = opts.page ?? 1;
    const limit = Math.min(opts.limit ?? 20, 100);
    const where: any = { orgId };
    if (opts.status) where.status = opts.status;
    const [data, total] = await Promise.all([
      this.prisma.offer.findMany({
        where,
        include: {
          application: {
            include: {
              candidate: { select: { id: true, name: true, email: true } },
            },
          },
          template: { select: { id: true, name: true } },
          compensation: { select: { fixedAnnual: true, currency: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.offer.count({ where }),
    ]);
    return {
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async listEligibleApplications(orgId: string) {
    const applications = await this.prisma.candidateApplication.findMany({
      where: {
        hiringPlan: { orgId },
        offer: null,
        OR: [{ status: 'SELECTED' }, { decision: { decision: 'SELECTED' } }],
      },
      include: {
        candidate: { select: { id: true, name: true, email: true } },
        mandate: { select: { title: true, ...MANDATE_PUBLIC_EMPLOYER_SELECT } },
        hiringPlan: {
          select: {
            id: true,
            title: true,
            designation: true,
            department: true,
            organization: { select: { name: true } },
          },
        },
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
      orderBy: { completedAt: 'desc' },
    });
    return applications.map((row) => {
      const { mandate, ...application } = withCurrentJobTitle(row);
      const isConfidential = mandate ? isEmployerHidden(mandate) : false;
      return {
        ...application,
        employer: {
          /** On the letter unless HR enters a legal employer. */
          defaultName: publicApplicationEmployerName(
            { mandate, hiringPlan: application.hiringPlan },
            'Company',
          ),
          isConfidential,
          /** For HR to pick on purpose. The form must never fill it in by itself. */
          hiddenClientName: isConfidential ? (mandate?.clientCompany?.name ?? null) : null,
        },
      };
    });
  }

  async revoke(orgId: string, id: string) {
    const offer = await this.findOne(orgId, id);
    if (offer.status === OfferStatus.ACCEPTED) {
      throw new BadRequestException(
        'Accepted offers cannot be revoked through this path',
      );
    }
    return this.prisma.offer.update({
      where: { id },
      data: { status: OfferStatus.REVOKED },
    });
  }

  async markViewed(token: string) {
    const offer = await this.prisma.offer.findFirst({
      where: { candidateToken: token },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    const current = await expireOfferIfNeeded(this.prisma, offer);
    if (
      current.status !== OfferStatus.SENT &&
      current.status !== OfferStatus.VIEWED
    ) {
      return current;
    }
    if (current.firstViewedAt) return current;
    return this.prisma.offer.update({
      where: { id: current.id },
      data: {
        firstViewedAt: new Date(),
        status:
          current.status === OfferStatus.SENT
            ? OfferStatus.VIEWED
            : current.status,
      },
    });
  }

  async candidateDecline(token: string, reason: string, comment?: string) {
    const offer = await this.prisma.offer.findFirst({
      where: { candidateToken: token },
      include: {
        application: {
          include: {
            candidate: { select: { name: true } },
            mandate: { select: { title: true } },
            hiringPlan: { select: { title: true, designation: true } },
          },
        },
      },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    const current = await assertOfferCanRespond(
      this.prisma,
      offer,
      'declined',
    );
    const updated = await this.prisma.offer.update({
      where: { id: current.id },
      data: {
        status: OfferStatus.DECLINED,
        declinedAt: new Date(),
        declineReason: reason,
        negotiationLog: [
          ...((current.negotiationLog as unknown as any[]) ?? []),
          { type: 'DECLINE', reason, comment, at: new Date().toISOString() },
        ] as any,
      },
    });

    const candidateName = (offer as any).application?.candidate?.name || 'The candidate';
    const roleTitle =
      (offer as any).application?.mandate?.title ||
      (offer as any).application?.hiringPlan?.designation ||
      (offer as any).application?.hiringPlan?.title ||
      'the role';
    void this.notifyOfferResponse(
      current.orgId,
      current.id,
      'OFFER_DECLINED',
      `Offer Declined: ${candidateName} — ${roleTitle}`,
      `${candidateName} declined the offer for ${roleTitle}. Reason: ${reason}${comment ? ` — ${comment}` : ''}`,
    ).catch(() => null);

    return updated;
  }

  async candidateNegotiate(
    token: string,
    comment: string,
    counter?: Record<string, unknown>,
  ) {
    const offer = await this.prisma.offer.findFirst({
      where: { candidateToken: token },
      include: {
        application: {
          include: {
            candidate: { select: { name: true } },
            mandate: { select: { title: true } },
            hiringPlan: { select: { title: true, designation: true } },
          },
        },
      },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    const current = await assertOfferCanRespond(
      this.prisma,
      offer,
      'negotiated',
    );
    const existingLog = (current.negotiationLog as unknown as any[]) ?? [];
    const lastNegotiation = [...existingLog]
      .reverse()
      .find((entry) => entry?.type === 'NEGOTIATE' && entry?.at);
    const recentlyNegotiated =
      lastNegotiation &&
      Date.now() - new Date(lastNegotiation.at).getTime() < 5 * 60 * 1000;

    const log = [...existingLog];
    log.push({
      type: 'NEGOTIATE',
      comment,
      counter,
      at: new Date().toISOString(),
    });
    const updated = await this.prisma.offer.update({
      where: { id: current.id },
      data: { negotiationLog: log as any },
    });

    const candidateName = (offer as any).application?.candidate?.name || 'The candidate';
    const roleTitle =
      (offer as any).application?.mandate?.title ||
      (offer as any).application?.hiringPlan?.designation ||
      (offer as any).application?.hiringPlan?.title ||
      'the role';
    void this.notifyOfferResponse(
      current.orgId,
      current.id,
      'OFFER_NEGOTIATION',
      `Offer Counter / Question: ${candidateName} — ${roleTitle}`,
      `${candidateName} submitted a negotiation note for ${roleTitle}: ${comment}`,
      !recentlyNegotiated,
    ).catch(() => null);

    return updated;
  }
}

import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { sameEmail } from '../../common/account-email';
import { endedDeadlineCutoff, isDeadlineOver } from '../../common/application-deadline';
import {
  CONSENTED_REFERRAL_WHERE,
  hasCandidateConsent,
  maskReferralForCompany,
} from '../../common/candidate-consent';
import {
  CandidateSource,
  ConsentStatus,
  Mandate,
  MandateStatus,
  OwnershipStatus,
  Prisma,
} from '@prisma/client';
import { CreateMandateDto } from './dto/create-mandate.dto';
import { CheckPublicContentDto, UpdateMandateDto } from './dto/update-mandate.dto';
import {
  FilterMandateDto,
  MANDATE_SORT_FIELDS,
} from './dto/filter-mandate.dto';
import { ExportPipelineDto } from './dto/export-pipeline.dto';
import {
  buildPipelineReportFilename,
  filterAndSortPipelineApps,
  renderMandatePipelinePdfBuffer,
} from './pipeline-report.util';
import { UPDATABLE_REFERRAL_STATUSES } from './dto/update-referral-status.dto';
import {
  calculateReferralReward,
  getHiredAnnualSalary,
  withAgreedReward,
} from '../rewards/rewards.service';
import {
  CLAIM_REFERRAL_INCLUDE,
  isClaimInForce,
  isOwnApplicationClaim,
} from '../../common/claim-scope';
import { newGuestConfirmation } from '../../common/guest-application';
import { countFilledRole } from '../../common/filled-roles';
import { saveApplication } from '../../common/save-application';
import { isHiredStatus, reverseRewardForDeselection } from '../rewards/reward-reversal';
import { listedMandateWhere } from '../../common/mandate-projection';
import {
  canViewClientDetails,
  MANDATE_INTERNAL_EMPLOYER_INCLUDE,
  MANDATE_PUBLIC_EMPLOYER_SELECT,
  resolvePublicEmployer,
  sanitizeMandateEmployer,
  sanitizeMandateEmployerList,
  shownEmployerMatches,
  stripClientDetails,
  trimNullableOrgField,
} from '../../common/organization-profile';
import {
  checkPublicMandateContent,
  GuardedMandate,
  publicSlugRevealsInternalDetails,
  PublicContentReport,
} from '../../common/public-content-guard';
import { ClientCompanyKind } from '@prisma/client';
import { FileUploadService } from '../file-upload/file-upload.service';
import { JobQueueService } from '../job-queue/job-queue.service';
import { SubmitApplicationDto } from '../public-apply/dto/submit-application.dto';
import { AddMandateCandidateDto } from './dto/add-mandate-candidate.dto';
import {
  appendApplicationAttributionNote,
  buildCandidateBackgroundPatch,
  extractApplicationAttribution,
  formatEducationSummary,
  mapUtmToCandidateSource,
  sanitizeLinkedinUrl,
} from '../../common/candidate-profile.util';

/**
 * Public marketplace projection. Hiring-manager contact details, team notes,
 * recruiter ownership/gating terms (`ownershipPeriodDays`, `participationType`),
 * and referral/participation counts must never be exposed here.
 */
export const PUBLIC_MANDATE_SELECT = {
  id: true,
  publicSlug: true,
  orgId: true,
  title: true,
  department: true,
  description: true,
  requiredExperience: true,
  educationRequirement: true,
  mandatorySkills: true,
  preferredSkills: true,
  numberOfOpenings: true,
  location: true,
  workModel: true,
  employmentType: true,
  compensationMin: true,
  compensationMax: true,
  currency: true,
  acceptsDirectApply: true,
  acceptsReferrals: true,
  referralRewardAmount: true,
  referralRewardType: true,
  applicationDeadline: true,
  status: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  ...MANDATE_PUBLIC_EMPLOYER_SELECT,
} satisfies Prisma.MandateSelect;

export type PublicMandate = Prisma.MandateGetPayload<{
  select: typeof PUBLIC_MANDATE_SELECT;
}>;

// ── Shared response shapes ───────────────────────────────────────

export interface PaginatedResult<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}

export interface MandateStats {
  totalApplications: number;
  totalReferrals: number;
  referralsPendingConsent: number;
  referralsActivated: number;
  candidatesInPipeline: number;
  activeRecruiters: number;
}

export interface MandateWithStats extends Mandate {
  organization: { id: string; name: string };
  stats: MandateStats;
}

// ── Service ──────────────────────────────────────────────────────

import { EmailService } from '../comms/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WhatsappService } from '../notifications/whatsapp.service';
import { HireDetectionService } from '../hire-detection/hire-detection.service';

/** The signed-in person publishing a job. */
interface MandatePublisher {
  emailVerified?: boolean;
  isDemoAccount?: boolean;
}

@Injectable()
export class MandatesService {
  private readonly logger = new Logger(MandatesService.name);
  private readonly pipelineSetupLocks = new Map<
    string,
    Promise<{ mandate: Mandate; backingPlanId: string; stages: any[] }>
  >();
  private readonly pipelineSyncLocks = new Map<string, Promise<any[]>>();
  private lastGlobalAutoCloseMs = 0;
  private static readonly GLOBAL_AUTO_CLOSE_INTERVAL_MS = 60_000;

  private resolveOrderBy(
    sortBy?: string,
    sortOrder?: string,
    fallbackField: (typeof MANDATE_SORT_FIELDS)[number] = 'publishedAt',
  ): Prisma.MandateOrderByWithRelationInput {
    const normalized =
      sortBy === 'rewardAmount' ? 'referralRewardAmount' : sortBy;
    const allowedSet = new Set<string>(MANDATE_SORT_FIELDS);
    const field =
      normalized && allowedSet.has(normalized) ? normalized : fallbackField;
    const order: 'asc' | 'desc' = sortOrder === 'asc' ? 'asc' : 'desc';
    return { [field]: order } as Prisma.MandateOrderByWithRelationInput;
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly notifications: NotificationsService,
    private readonly whatsappService: WhatsappService,
    private readonly hireDetection: HireDetectionService,
    @Optional() private readonly fileUpload?: FileUploadService,
    @Optional() private readonly queue?: JobQueueService,
  ) {}

  private buildMandatePublicSlug(title: string, suffix?: string): string {
    const base =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60)
        .replace(/-+$/g, '') || 'role';
    const token = suffix || randomBytes(4).toString('hex');
    return `${base}-${token}`;
  }

  /**
   * What has to follow when jobs close, whether by hand or at their deadline: ask the candidates
   * still in progress whether they were hired, so a scout's hire isn't missed.
   */
  private afterClose(mandateIds: string[]): void {
    void (async () => {
      // One at a time, so closing many jobs at once doesn't flood the database or the mail queue
      for (const id of mandateIds) {
        await this.hireDetection
          .onMandateStatusChange(id, 'CLOSED')
          .catch((e) => this.logger.error(`Hire detection failed for mandate ${id}: ${e}`));
      }
    })();
  }

  /**
   * Auto-close mandates whose last day to apply is over everywhere. Job lists stop showing them
   * earlier, when the day ends in India.
   */
  async autoCloseExpiredMandates(orgId?: string): Promise<void> {
    if (!orgId) {
      const now = Date.now();
      if (
        now - this.lastGlobalAutoCloseMs <
        MandatesService.GLOBAL_AUTO_CLOSE_INTERVAL_MS
      ) {
        return;
      }
      this.lastGlobalAutoCloseMs = now;
    }
    try {
      // Returns only the jobs this call closed, so candidates are asked once per job
      const closed = await this.prisma.mandate.updateManyAndReturn({
        where: {
          status: MandateStatus.ACTIVE,
          applicationDeadline: {
            lt: endedDeadlineCutoff(),
          },
          ...(orgId ? { orgId } : {}),
        },
        data: {
          status: MandateStatus.CLOSED,
        },
        select: { id: true },
      });
      if (closed.length > 0) this.afterClose(closed.map((mandate) => mandate.id));
    } catch (err) {
      this.logger.warn(`Failed to auto-close expired mandates: ${err}`);
    }
  }

  private parseApplicationDeadline(val?: string | null): Date | undefined {
    if (!val) return undefined;
    // Set deadline to 11:59:59 PM in Indian Standard Time (IST, UTC+5:30)
    if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z?)?$/.test(val)) {
      const datePart = val.slice(0, 10);
      return new Date(`${datePart}T23:59:59.999+05:30`);
    }
    const d = new Date(val);
    return isNaN(d.getTime()) ? undefined : d;
  }

  // ── Helpers ────────────────────────────────────────────────────

  private buildWhereClause(
    filter: FilterMandateDto,
    extraWhere: Prisma.MandateWhereInput = {},
    options?: { isInternalOrgQuery?: boolean; matchInternalCodes?: boolean },
  ): Prisma.MandateWhereInput {
    const isInternal = Boolean(options?.isInternalOrgQuery);
    const where: Prisma.MandateWhereInput = { ...extraWhere };
    const andClauses: Prisma.MandateWhereInput[] = [];

    if (filter.q) {
      where.OR = [
        { title: { contains: filter.q, mode: 'insensitive' } },
        { description: { contains: filter.q, mode: 'insensitive' } },
        { department: { contains: filter.q, mode: 'insensitive' } },
        ...(isInternal
          ? [
              {
                clientCompany: {
                  name: { contains: filter.q, mode: 'insensitive' as const },
                },
              },
              {
                partnerAgency: {
                  name: { contains: filter.q, mode: 'insensitive' as const },
                },
              },
              // Only for roles that are shown the code, or a search could be used to guess it
              ...(options?.matchInternalCodes
                ? [
                    {
                      internalRefCode: {
                        contains: filter.q,
                        mode: 'insensitive' as const,
                      },
                    },
                  ]
                : []),
            ]
          : [
              // Never allow probing confidential client names via public/candidate/scout search
              ...shownEmployerMatches(filter.q),
            ]),
      ];
    }

    if (filter.location) {
      where.location = { contains: filter.location, mode: 'insensitive' };
    }

    if (filter.workModel) {
      where.workModel = { equals: filter.workModel, mode: 'insensitive' };
    }

    if (filter.department) {
      where.department = { contains: filter.department, mode: 'insensitive' };
    }

    if (filter.industry) {
      andClauses.push({
        OR: [
          {
            clientCompany: {
              industry: { equals: filter.industry, mode: 'insensitive' },
            },
          },
          {
            clientCompanyId: null,
            organization: {
              industry: { equals: filter.industry, mode: 'insensitive' },
            },
          },
        ],
      });
    }

    if (isInternal && filter.clientCompanyId) {
      where.clientCompanyId = filter.clientCompanyId;
    }

    if (isInternal && filter.partnerAgencyId) {
      where.partnerAgencyId = filter.partnerAgencyId;
    }

    if (filter.status) {
      where.status = filter.status;
    }

    if (filter.employmentType) {
      where.employmentType = {
        contains: filter.employmentType,
        mode: 'insensitive',
      };
    }

    if (filter.minReward !== undefined) {
      where.referralRewardAmount = {
        ...(where.referralRewardAmount as object),
        gte: filter.minReward,
      };
    }

    if (filter.maxReward !== undefined) {
      where.referralRewardAmount = {
        ...(where.referralRewardAmount as object),
        lte: filter.maxReward,
      };
    }

    // Skills filter — mandate must contain ALL specified skills
    if (filter.skills) {
      const skillsList = filter.skills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (skillsList.length > 0) {
        // JSON contains check — check if any mandatory skill matches
        for (const skill of skillsList) {
          andClauses.push({ mandatorySkills: { array_contains: skill } });
        }
      }
    }

    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    return where;
  }

  /** Loads a client or agency from this org. Inactive ones are only allowed if already linked. */
  private async findSelectableEmployer(
    orgId: string,
    id: string,
    kind: ClientCompanyKind,
    linkedId?: string | null,
  ) {
    const label =
      kind === ClientCompanyKind.PARTNER_AGENCY ? 'partner agency' : 'client company';
    const record = await this.prisma.clientCompany.findFirst({
      where: { id, orgId, kind },
      select: MANDATE_INTERNAL_EMPLOYER_INCLUDE.clientCompany.select,
    });
    if (!record) {
      throw new BadRequestException(
        `Selected ${label} does not belong to your organization.`,
      );
    }
    if (!record.isActive && record.id !== linkedId) {
      throw new BadRequestException(
        `"${record.name}" is inactive. Choose an active ${label}.`,
      );
    }
    return record;
  }

  /**
   * Validates the client/agency selection and returns the columns to save, plus the
   * records the mandate will have afterwards. `current` is null when creating.
   */
  private async resolveMandateEmployerFields(
    orgId: string,
    dto: Partial<CreateMandateDto>,
    current: Awaited<ReturnType<MandatesService['findOwnMandate']>> | null,
  ) {
    const patch: Record<string, any> = {};
    const linkedClientId = current?.clientCompanyId ?? null;
    const linkedAgencyId = current?.partnerAgencyId ?? null;
    let clientCompany: (GuardedMandate['clientCompany'] & { parentId?: string | null }) | null =
      current?.clientCompany ?? null;
    let partnerAgency: GuardedMandate['partnerAgency'] = current?.partnerAgency ?? null;

    if (dto.clientCompanyId !== undefined) {
      const client = dto.clientCompanyId
        ? await this.findSelectableEmployer(
            orgId,
            dto.clientCompanyId,
            ClientCompanyKind.CLIENT_COMPANY,
            linkedClientId,
          )
        : null;
      patch.clientCompanyId = client?.id ?? null;
      clientCompany = client;
    }

    if (dto.partnerAgencyId !== undefined) {
      const agency = dto.partnerAgencyId
        ? await this.findSelectableEmployer(
            orgId,
            dto.partnerAgencyId,
            ClientCompanyKind.PARTNER_AGENCY,
            linkedAgencyId,
          )
        : null;
      patch.partnerAgencyId = agency?.id ?? null;
      partnerAgency = agency;
    }

    // Only checked when the selection changes, so unrelated edits to older mandates still save.
    const clientId = patch.clientCompanyId !== undefined ? patch.clientCompanyId : linkedClientId;
    const agencyId = patch.partnerAgencyId !== undefined ? patch.partnerAgencyId : linkedAgencyId;
    if (
      (clientId !== linkedClientId || agencyId !== linkedAgencyId) &&
      clientCompany?.parentId &&
      clientCompany.parentId !== agencyId
    ) {
      throw new BadRequestException(
        `"${clientCompany.name}" belongs to a different partner agency. Select that agency or choose another client.`,
      );
    }

    if (dto.hideClientIdentity !== undefined) {
      patch.hideClientIdentity = Boolean(dto.hideClientIdentity);
    } else if (!current) {
      patch.hideClientIdentity = false;
    }

    if (dto.showPostedVia !== undefined) {
      patch.showPostedVia = Boolean(dto.showPostedVia);
    } else if (!current) {
      patch.showPostedVia = false;
    }

    for (const field of [
      'displayCompanyName',
      'displayCompanyDescription',
      'internalRefCode',
      'internalNotes',
    ] as const) {
      if (dto[field] !== undefined) {
        patch[field] = trimNullableOrgField(dto[field]) ?? null;
      }
    }

    return { patch, clientCompany, partnerAgency };
  }

  /** Adds the org's saved companies to a hidden job with no client linked, for the text check. */
  private async withSavedCompanies<T extends GuardedMandate>(
    orgId: string,
    mandate: T,
  ): Promise<T> {
    if (!mandate.hideClientIdentity || mandate.clientCompany) return mandate;
    const savedCompanies = await this.prisma.clientCompany.findMany({
      where: { orgId },
      select: {
        kind: true,
        name: true,
        website: true,
        internalCode: true,
        contactName: true,
        contactEmail: true,
        contactPhone: true,
      },
    });
    return { ...mandate, savedCompanies };
  }

  /** Company form check: what would stop this text going live, and what to double-check. */
  async checkPublicContent(
    orgId: string,
    { detectedEmployerName, detectedEmployerWebsite, ...dto }: CheckPublicContentDto,
  ): Promise<PublicContentReport> {
    const loadCompany = (id?: string | null) =>
      id
        ? this.prisma.clientCompany.findFirst({
            where: { id, orgId },
            select: MANDATE_INTERNAL_EMPLOYER_INCLUDE.clientCompany.select,
          })
        : null;
    const [organization, clientCompany, partnerAgency] = await Promise.all([
      this.prisma.organization.findUnique({
        where: { id: orgId },
        select: MANDATE_INTERNAL_EMPLOYER_INCLUDE.organization.select,
      }),
      loadCompany(dto.clientCompanyId),
      loadCompany(dto.partnerAgencyId),
    ]);
    return checkPublicMandateContent(
      await this.withSavedCompanies(orgId, {
        ...dto,
        hideClientIdentity: Boolean(dto.hideClientIdentity), // a new mandate is saved as not hidden
        orgId,
        organization,
        clientCompany,
        partnerAgency,
        detectedEmployer: { name: detectedEmployerName, website: detectedEmployerWebsite },
      }),
    );
  }

  private assertPublicContentIsSafe(mandate: GuardedMandate, intro: string): void {
    const { blockers } = checkPublicMandateContent(mandate);
    if (blockers.length === 0) return;
    throw new BadRequestException(
      `${intro} Candidates and scouts would see internal details: ${blockers
        .map((issue) => issue.message)
        .join(' ')}`,
    );
  }

  /**
   * Public links are normally frozen at first publish. If the frozen link spells out an
   * internal code or a hidden client's name, returns a clean replacement; otherwise undefined.
   */
  private replacementForRevealingSlug(
    mandate: GuardedMandate & { id: string; title: string; publicSlug?: string | null },
  ): string | undefined {
    if (!publicSlugRevealsInternalDetails(mandate.publicSlug, mandate)) return undefined;
    const replacement = this.buildMandatePublicSlug(mandate.title, mandate.id.slice(0, 8));
    return publicSlugRevealsInternalDetails(replacement, mandate) ? undefined : replacement;
  }

  private async getMandateStats(mandateId: string): Promise<MandateStats> {
    const [
      totalApplications,
      referrals,
      activeParticipations,
      distinctReferralRecruiters,
    ] = await Promise.all([
      this.prisma.candidateApplication.count({
        where: { mandateId, referralId: null },
      }),
      this.prisma.referral.groupBy({
        by: ['status'],
        where: { mandateId },
        _count: { status: true },
      }),
      this.prisma.mandateParticipation.count({
        where: { mandateId, status: 'ACTIVE' },
      }),
      this.prisma.referral.findMany({
        where: { mandateId },
        select: { recruiterId: true },
        distinct: ['recruiterId'],
      }),
    ]);

    const activeRecruiters = Math.max(
      activeParticipations,
      distinctReferralRecruiters.length,
    );

    const referralsByStatus: Record<string, number> = {};
    for (const r of referrals) {
      referralsByStatus[r.status] = r._count.status;
    }

    const candidatesInPipeline =
      totalApplications +
      (referralsByStatus['CANDIDATE_ACCEPTED'] ?? 0) +
      (referralsByStatus['ACTIVATED'] ?? 0) +
      (referralsByStatus['UNDER_REVIEW'] ?? 0) +
      (referralsByStatus['SHORTLISTED'] ?? 0) +
      (referralsByStatus['INTERVIEW'] ?? 0) +
      (referralsByStatus['SELECTED'] ?? 0) +
      (referralsByStatus['HIRED'] ?? 0);

    return {
      totalApplications,
      totalReferrals: Object.values(referralsByStatus).reduce(
        (a, b) => a + b,
        0,
      ),
      referralsPendingConsent:
        (referralsByStatus['PENDING_CONSENT'] ?? 0) +
        (referralsByStatus['CONSENT_REQUESTED'] ?? 0),
      referralsActivated: referralsByStatus['ACTIVATED'] ?? 0,
      candidatesInPipeline,
      activeRecruiters,
    };
  }

  // ── Company: CRUD ──────────────────────────────────────────────

  async create(orgId: string, dto: CreateMandateDto): Promise<Mandate> {
    if (
      dto.compensationMin != null &&
      dto.compensationMax != null &&
      dto.compensationMin > dto.compensationMax
    ) {
      throw new BadRequestException(
        'Minimum compensation cannot exceed maximum compensation.',
      );
    }

    if (
      dto.referralRewardType === 'PERCENTAGE' &&
      dto.referralRewardAmount != null &&
      (dto.referralRewardAmount < 0 || dto.referralRewardAmount > 100)
    ) {
      throw new BadRequestException(
        'Percentage referral reward must be between 0 and 100%.',
      );
    }

    const { patch: employerFields } = await this.resolveMandateEmployerFields(
      orgId,
      dto,
      null,
    );

    return this.prisma.mandate.create({
      data: {
        orgId,
        publicSlug: this.buildMandatePublicSlug(dto.title),
        ...employerFields,
        title: dto.title,
        department: dto.department,
        description: dto.description,
        requiredExperience: dto.requiredExperience,
        educationRequirement: dto.educationRequirement,
        mandatorySkills: dto.mandatorySkills ?? [],
        preferredSkills: dto.preferredSkills ?? [],
        numberOfOpenings: dto.numberOfOpenings ?? 1,
        location: dto.location,
        workModel: dto.workModel,
        employmentType: dto.employmentType,
        compensationMin: dto.compensationMin || null,
        compensationMax: dto.compensationMax || null,
        currency: dto.currency ?? 'INR',
        applicationDeadline: this.parseApplicationDeadline(dto.applicationDeadline),
        acceptsDirectApply: dto.acceptsDirectApply ?? true,
        acceptsReferrals: dto.acceptsReferrals ?? true,
        participationType: dto.participationType ?? 'OPEN',
        referralRewardAmount: dto.referralRewardAmount || null,
        referralRewardType: dto.referralRewardType,
        ownershipPeriodDays: dto.ownershipPeriodDays ?? 180,
        expectedTimeline: dto.expectedTimeline,
        noticePeriodPref: dto.noticePeriodPref,
        interviewProcess: dto.interviewProcess ?? [],
        hiringManagerName: dto.hiringManagerName,
        hiringManagerTitle: dto.hiringManagerTitle,
        hiringManagerPhone: dto.hiringManagerPhone,
        hiringManagerWhatsappOptIn:
          dto.hiringManagerWhatsappOptIn === true && Boolean(dto.hiringManagerPhone?.trim()),
        teamDescription: dto.teamDescription,
        status: 'DRAFT',
      },
      include: MANDATE_INTERNAL_EMPLOYER_INCLUDE,
    });
  }

  async update(
    orgId: string,
    id: string,
    dto: UpdateMandateDto,
  ): Promise<Mandate> {
    const mandate = await this.findOwnMandate(orgId, id);

    if (mandate.status === 'CLOSED' || mandate.status === 'FILLED') {
      throw new ForbiddenException('Cannot edit a closed or filled mandate.');
    }

    const effectiveMin =
      dto.compensationMin !== undefined
        ? dto.compensationMin
        : Number(mandate.compensationMin) || undefined;
    const effectiveMax =
      dto.compensationMax !== undefined
        ? dto.compensationMax
        : Number(mandate.compensationMax) || undefined;

    if (
      effectiveMin != null &&
      effectiveMax != null &&
      effectiveMin > effectiveMax
    ) {
      throw new BadRequestException(
        'Minimum compensation cannot exceed maximum compensation.',
      );
    }

    const effectiveType = dto.referralRewardType ?? mandate.referralRewardType;
    const effectiveAmount =
      dto.referralRewardAmount !== undefined
        ? dto.referralRewardAmount
        : Number(mandate.referralRewardAmount) || undefined;

    if (
      effectiveType === 'PERCENTAGE' &&
      effectiveAmount != null &&
      (effectiveAmount < 0 || effectiveAmount > 100)
    ) {
      throw new BadRequestException(
        'Percentage referral reward must be between 0 and 100%.',
      );
    }

    const shouldRefreshDraftSlug =
      mandate.status === 'DRAFT' &&
      typeof dto.title === 'string' &&
      dto.title.trim().length > 0 &&
      dto.title.trim() !== (mandate.title || '').trim();

    const {
      patch: employerFields,
      clientCompany,
      partnerAgency,
    } = await this.resolveMandateEmployerFields(orgId, dto, mandate);

    let publicSlug = shouldRefreshDraftSlug
      ? this.buildMandatePublicSlug(dto.title!.trim(), mandate.id.slice(0, 8))
      : undefined;

    // Drafts are private and checked at publish. Paused jobs keep their public page, so
    // every edit after the first publish is checked here.
    if (mandate.status !== 'DRAFT') {
      const definedChanges = Object.fromEntries(
        Object.entries(dto).filter(([, value]) => value !== undefined),
      );
      const next = await this.withSavedCompanies(orgId, {
        ...mandate,
        ...definedChanges,
        ...employerFields,
        clientCompany,
        partnerAgency,
      });
      this.assertPublicContentIsSafe(next, 'Changes not saved.');
      publicSlug = this.replacementForRevealingSlug(next);
    }

    // Consent was given for the old number, so a new one has to be agreed to again
    const isNewPhone =
      dto.hiringManagerPhone !== undefined &&
      (dto.hiringManagerPhone ?? '').trim() !== (mandate.hiringManagerPhone ?? '').trim();

    const updateMandate = this.prisma.mandate.update({
      where: { id },
      data: {
        ...dto,
        ...employerFields,
        ...(publicSlug ? { publicSlug } : {}),
        ...(isNewPhone ? { hiringManagerWhatsappOptIn: dto.hiringManagerWhatsappOptIn === true } : {}),
        // null clears a saved value; undefined leaves it alone.
        applicationDeadline:
          dto.applicationDeadline === null
            ? null
            : this.parseApplicationDeadline(dto.applicationDeadline),
        interviewProcess: dto.interviewProcess ?? undefined,
      },
      include: MANDATE_INTERNAL_EMPLOYER_INCLUDE,
    });
    if (!dto.title) return updateMandate;

    // The pipeline's own hiring plan holds a copy of the title. Also done when the title is sent
    // unchanged, so saving a job that was renamed earlier repairs its plan.
    const [updated] = await this.prisma.$transaction([
      updateMandate,
      this.prisma.hiringPlan.updateMany({
        where: { orgId, notes: this.buildMandatePipelineNote(id) },
        data: { title: dto.title, designation: dto.title },
      }),
    ]);
    return updated;
  }

  /** `role` is the caller's: without a role that manages clients, client details are left out. */
  async findByOrg(
    orgId: string,
    filter: FilterMandateDto,
    role?: string | null,
  ): Promise<PaginatedResult<Mandate>> {
    await this.autoCloseExpiredMandates(orgId);
    const showClientDetails = canViewClientDetails(role);
    const where = this.buildWhereClause(
      filter,
      { orgId },
      { isInternalOrgQuery: true, matchInternalCodes: showClientDetails },
    );
    const page = filter.page ?? 1;
    const limit = Math.min(filter.limit ?? 20, 100);
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.prisma.mandate.findMany({
        where,
        skip,
        take: limit,
        orderBy: this.resolveOrderBy(filter.sortBy, filter.sortOrder, 'createdAt'),
        include: {
          ...MANDATE_INTERNAL_EMPLOYER_INCLUDE,
          _count: {
            select: {
              referrals: true,
              applications: { where: { referralId: null } },
              participations: true,
            },
          },
        },
      }),
      this.prisma.mandate.count({ where }),
    ]);

    // Align recruiter count with getMandateStats(): max(active participations, distinct referral recruiters)
    const mandateIds = data.map((m) => m.id);
    const activeParticipationMap = new Map<string, number>();
    const referralRecruiterMap = new Map<string, number>();

    if (
      mandateIds.length > 0 &&
      (this.prisma as any).mandateParticipation?.groupBy &&
      (this.prisma as any).referral?.findMany
    ) {
      const [activeParticipations, distinctReferralRecruiters] = await Promise.all([
        this.prisma.mandateParticipation.groupBy({
          by: ['mandateId'],
          where: { mandateId: { in: mandateIds }, status: 'ACTIVE' },
          _count: { recruiterId: true },
        }),
        this.prisma.referral.findMany({
          where: { mandateId: { in: mandateIds } },
          select: { mandateId: true, recruiterId: true },
          distinct: ['mandateId', 'recruiterId'],
        }),
      ]);

      for (const row of activeParticipations) {
        activeParticipationMap.set(row.mandateId, row._count.recruiterId);
      }
      for (const row of distinctReferralRecruiters) {
        referralRecruiterMap.set(
          row.mandateId,
          (referralRecruiterMap.get(row.mandateId) ?? 0) + 1,
        );
      }
    }

    const enrichedData = data.map((m: any) => {
      if (!m._count) return m;
      const activeCount = Math.max(
        activeParticipationMap.get(m.id) ?? m._count.participations ?? 0,
        referralRecruiterMap.get(m.id) ?? 0,
      );
      return {
        ...m,
        _count: {
          ...m._count,
          participations: activeCount,
        },
      };
    });

    return {
      data: showClientDetails ? enrichedData : enrichedData.map(stripClientDetails),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        hasNextPage: skip + limit < total,
        hasPreviousPage: page > 1,
      },
    };
  }

  /** `role` is the caller's: without a role that manages clients, client details are left out. */
  async findOne(orgId: string, id: string, role?: string | null): Promise<MandateWithStats> {
    await this.autoCloseExpiredMandates(orgId);
    const ownMandate = await this.findOwnMandate(orgId, id);
    const mandate = canViewClientDetails(role) ? ownMandate : stripClientDetails(ownMandate);
    const stats = await this.getMandateStats(id);

    return {
      ...mandate,
      stats,
      _count: {
        referrals: stats.totalReferrals,
        applications: stats.totalApplications,
        participations: stats.activeRecruiters,
      },
    } as any;
  }

  async findForMarketplace(id: string, recruiterId?: string) {
    const mandate = await this.prisma.mandate.findUnique({
      where: { id, status: 'ACTIVE' },
      select: {
        id: true,
        orgId: true,
        publicSlug: true,
        title: true,
        department: true,
        description: true,
        requiredExperience: true,
        educationRequirement: true,
        mandatorySkills: true,
        preferredSkills: true,
        numberOfOpenings: true,
        location: true,
        workModel: true,
        employmentType: true,
        compensationMin: true,
        compensationMax: true,
        currency: true,
        noticePeriodPref: true,
        interviewProcess: true,
        expectedTimeline: true,
        hiringManagerName: true,
        hiringManagerTitle: true,
        teamDescription: true,
        applicationDeadline: true,
        acceptsDirectApply: true,
        acceptsReferrals: true,
        participationType: true,
        referralRewardAmount: true,
        referralRewardType: true,
        ownershipPeriodDays: true,
        status: true,
        publishedAt: true,
        createdAt: true,
        updatedAt: true,
        ...MANDATE_PUBLIC_EMPLOYER_SELECT,
        _count: { select: { participations: true } },
      },
    });

    if (!mandate) {
      throw new NotFoundException('Mandate not found or not active');
    }

    let isJoined = false;
    if (recruiterId) {
      const participation = await this.prisma.mandateParticipation.findUnique({
        where: { mandateId_recruiterId: { recruiterId, mandateId: id } },
      });
      if (participation && participation.status === 'ACTIVE') {
        isJoined = true;
      }
    }
    // The same answer as for a wrong ID, so a guessed or forwarded link reveals nothing
    if (mandate.participationType === 'INVITE_ONLY' && !isJoined) {
      throw new NotFoundException('Mandate not found or not active');
    }

    return { ...sanitizeMandateEmployer(mandate), isJoined };
  }

  /**
   * Off unless REQUIRE_VERIFIED_EMAIL_TO_PUBLISH is exactly "true". Turn it on only after every
   * live company account has a verified email in Auth0, or those companies can't publish.
   */
  private assertCanPublish(publisher?: MandatePublisher): void {
    if (process.env.REQUIRE_VERIFIED_EMAIL_TO_PUBLISH !== 'true') return;
    if (publisher?.emailVerified === true || publisher?.isDemoAccount === true) return;
    throw new ForbiddenException(
      'Please verify your email address before you publish this job. Your draft is saved. Open the verification email we sent you, then sign in again.',
    );
  }

  async publish(
    orgId: string,
    id: string,
    publisher?: MandatePublisher,
  ): Promise<Mandate> {
    this.assertCanPublish(publisher);
    const mandate = await this.findOwnMandate(orgId, id);

    if (mandate.status !== 'DRAFT' && mandate.status !== 'PAUSED') {
      throw new BadRequestException(
        `Cannot publish a mandate with status '${mandate.status}'. Only DRAFT or PAUSED mandates can be published.`,
      );
    }

    if (
      !mandate.title ||
      !mandate.description ||
      (mandate.mandatorySkills as string[]).length === 0
    ) {
      throw new BadRequestException(
        'Mandate must have a title, description, and at least one required skill before publishing.',
      );
    }

    const guarded = await this.withSavedCompanies(orgId, mandate);
    this.assertPublicContentIsSafe(guarded, 'Not published.');
    const publicSlug = mandate.publicSlug
      ? this.replacementForRevealingSlug(guarded)
      : this.buildMandatePublicSlug(mandate.title, mandate.id.slice(0, 8));

    const updated = await this.prisma.mandate.update({
      where: { id },
      data: {
        status: 'ACTIVE',
        publishedAt: new Date(),
        ...(publicSlug ? { publicSlug } : {}),
      },
      include: MANDATE_INTERNAL_EMPLOYER_INCLUDE,
    });

    if (updated.hiringManagerName) {
      // Send WhatsApp notification to the manager
      const baseUrl = (process.env.FRONTEND_URL || 'https://questedge.in').replace(/\/+$/, '');
      const appLink = `${baseUrl}/jobs/${updated.publicSlug || updated.id}`;
      if (updated.hiringManagerPhone) {
        this.whatsappService
          .sendWhatsAppNotification({
            phone: updated.hiringManagerPhone,
            hasOptedIn: updated.hiringManagerWhatsappOptIn === true,
            managerName: updated.hiringManagerName,
            title: updated.title,
            status: 'ACTIVE',
            link: appLink,
          })
          .catch((e) => this.logger.warn(`WhatsApp message not sent: ${e?.message || e}`));
      }
    }

    return updated;
  }

  async pause(orgId: string, id: string): Promise<Mandate> {
    const mandate = await this.findOwnMandate(orgId, id);

    if (mandate.status !== 'ACTIVE') {
      throw new BadRequestException('Only ACTIVE mandates can be paused.');
    }

    return this.prisma.mandate.update({
      where: { id },
      data: { status: 'PAUSED' },
      include: MANDATE_INTERNAL_EMPLOYER_INCLUDE,
    });
  }

  async close(orgId: string, id: string): Promise<Mandate> {
    await this.findOwnMandate(orgId, id);

    const updated = await this.prisma.mandate.update({
      where: { id },
      data: { status: 'CLOSED' },
      include: MANDATE_INTERNAL_EMPLOYER_INCLUDE,
    });

    this.afterClose([id]);

    return updated;
  }

  async fill(orgId: string, id: string): Promise<Mandate> {
    const mandate = await this.findOwnMandate(orgId, id);

    if (mandate.status !== 'ACTIVE' && mandate.status !== 'PAUSED') {
      throw new BadRequestException(
        `Cannot mark a ${mandate.status} mandate as filled. Only ACTIVE or PAUSED mandates can be filled.`,
      );
    }

    const updated = await this.prisma.mandate.update({
      where: { id },
      data: { status: 'FILLED', filledAt: new Date() },
      include: MANDATE_INTERNAL_EMPLOYER_INCLUDE,
    });

    // Hire bypass detection: auto-trigger candidate check-ins for all active referrals
    this.hireDetection
      .onMandateStatusChange(id, 'FILLED')
      .catch((e) => console.error('Hire detection hook failed:', e));

    return updated;
  }

  async remove(orgId: string, id: string): Promise<void> {
    const mandate = await this.findOwnMandate(orgId, id);

    if (mandate.status !== 'DRAFT') {
      throw new ForbiddenException(
        'Only DRAFT mandates can be deleted. Pause or Close active mandates instead.',
      );
    }

    await this.prisma.mandate.delete({ where: { id } });
  }

  // ── Public: Discovery (no auth) ─────────────────────────────────

  async publicDiscover(
    filter: FilterMandateDto,
  ): Promise<PaginatedResult<PublicMandate>> {
    await this.autoCloseExpiredMandates();
    const where = this.buildWhereClause(filter);
    where.status = 'ACTIVE';
    Object.assign(where, listedMandateWhere());
    const deadlineFilter: Prisma.MandateWhereInput = {
      OR: [
        { applicationDeadline: null },
        { applicationDeadline: { gte: new Date() } },
      ],
    };
    where.AND = Array.isArray(where.AND)
      ? [...where.AND, deadlineFilter]
      : [deadlineFilter];
    const page = filter.page ?? 1;
    const limit = Math.min(filter.limit ?? 20, 100);
    const skip = (page - 1) * limit;

    const [mandates, total] = await Promise.all([
      this.prisma.mandate.findMany({
        where,
        skip,
        take: limit,
        orderBy: this.resolveOrderBy(filter.sortBy, filter.sortOrder, 'publishedAt'),
        select: PUBLIC_MANDATE_SELECT,
      }),
      this.prisma.mandate.count({ where }),
    ]);

    return {
      data: sanitizeMandateEmployerList(mandates),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        hasNextPage: skip + limit < total,
        hasPreviousPage: page > 1,
      },
    };
  }

  /**
   * Public shareable lookup for a single mandate by UUID or publicSlug.
   * Excludes DRAFT, INVITE_ONLY, and demo-org mandates, while returning closed/paused/filled
   * roles so shared links render a clear status banner rather than a generic 404.
   */
  private async queryPublicMandate<T extends Prisma.MandateSelect>(
    idOrSlug: string,
    select: T,
  ): Promise<Prisma.MandateGetPayload<{ select: T }>> {
    await this.autoCloseExpiredMandates();
    const key = (idOrSlug || '').trim();
    if (!key) {
      throw new NotFoundException('Job posting not found');
    }

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        key,
      );

    const mandate = await this.prisma.mandate.findFirst({
      where: {
        ...(isUuid ? { id: key } : { publicSlug: key }),
        status: { not: 'DRAFT' },
        ...listedMandateWhere(),
      },
      select,
    });

    if (!mandate) {
      throw new NotFoundException('Job posting not found');
    }

    return mandate as Prisma.MandateGetPayload<{ select: T }>;
  }

  async findPublicMandate(idOrSlug: string): Promise<PublicMandate> {
    const mandate = await this.queryPublicMandate(idOrSlug, PUBLIC_MANDATE_SELECT);
    return sanitizeMandateEmployer(mandate);
  }

  private validateResumeFile(file: Express.Multer.File): void {
    const maxBytes = 10 * 1024 * 1024;
    if (file.size > maxBytes) {
      throw new BadRequestException('Resume file size must not exceed 10 MB');
    }
    const allowedMimes = new Set([
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
    ]);
    const allowedExt = /\.(pdf|docx?)$/i.test(file.originalname || '');
    if (!allowedMimes.has(file.mimetype) && !allowedExt) {
      throw new BadRequestException('Please upload a PDF or DOCX resume');
    }
    if (!this.fileUpload) {
      throw new BadRequestException('Resume upload service is unavailable');
    }
  }

  /**
   * Shared candidate + application creation flow used by both public Guest Apply
   * and HR manual intake inside the Mandate Pipeline Kanban.
   */
  private async upsertCandidateAndCreateApplication(params: {
    mandate: { id: string; orgId: string };
    dto: {
      name: string;
      email: string;
      phone?: string;
      currentRole?: string;
      currentCompany?: string;
      experienceYears?: number;
      education?: string;
      noticePeriodDays?: number;
      expectedCtc?: number;
      coverLetter?: string;
      linkedinUrl?: string;
      utmSource?: string;
      utmMedium?: string;
      utmCampaign?: string;
    };
    file?: Express.Multer.File;
    extraNote?: string;
    /** A guest typed this email. If it has an account, its owner must confirm the application. */
    isGuest: boolean;
    duplicateMessage: string;
    /** Stops company staff adding someone a scout already referred. Never shown to guests. */
    claimConflictMessage?: string;
  }): Promise<{
    applicationId: string;
    candidateId: string;
    aiScoringQueued: boolean;
    confirmToken?: string;
  }> {
    const { mandate, dto, file } = params;
    const email = dto.email.trim().toLowerCase();
    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('Full name is required');
    }

    const { backingPlanId, stages } = await this.ensureMandatePipelineSetup(
      mandate.orgId,
      mandate.id,
    );

    const candidateProfile = this.prisma.candidateProfile?.findFirst
      ? await this.prisma.candidateProfile.findFirst({
          where: { email: sameEmail(email) },
          select: { id: true },
        })
      : null;

    if (params.claimConflictMessage && candidateProfile) {
      const existingClaim = await this.prisma.claimScope.findFirst({
        where: {
          candidateProfileId: candidateProfile.id,
          mandateId: mandate.id,
          status: OwnershipStatus.ACTIVE,
        },
        include: CLAIM_REFERRAL_INCLUDE,
      });
      if (isClaimInForce(existingClaim)) {
        throw new ConflictException(
          isOwnApplicationClaim(existingClaim)
            ? params.duplicateMessage
            : params.claimConflictMessage,
        );
      }
    }

    const existingCandidate = await this.prisma.candidate.findFirst({
      where: {
        orgId: mandate.orgId,
        email: sameEmail(email),
      },
    });

    if (existingCandidate) {
      const existingApp = await this.prisma.candidateApplication.findFirst({
        where: {
          // Applicants can come back after withdrawing. Staff reopen that application instead.
          ...(params.isGuest ? { status: { not: 'WITHDRAWN' } } : {}),
          candidateId: existingCandidate.id,
          OR: [{ mandateId: mandate.id }, { hiringPlanId: backingPlanId }],
        },
      });
      if (existingApp) {
        throw new ConflictException(params.duplicateMessage);
      }
    }

    const attributionInput = {
      source: dto.utmSource,
      medium: dto.utmMedium,
      campaign: dto.utmCampaign,
      linkedinUrl: dto.linkedinUrl,
    };
    // The application stays off the account, and off the resume the company already has for this
    // person, until the owner of the email confirms it.
    const confirmation =
      params.isGuest && candidateProfile ? newGuestConfirmation(candidateProfile.id) : null;
    const holdResume = Boolean(confirmation && existingCandidate?.resumeUrl);

    const candidateId = existingCandidate?.id ?? randomUUID();
    const resumeKey = file ? await this.fileUpload!.uploadResume(file, candidateId) : null;
    const notes = appendApplicationAttributionNote(
      existingCandidate?.notes ?? null,
      attributionInput,
      holdResume
        ? 'Sent a new resume. It replaces the one on file once they confirm their email.'
        : params.extraNote,
      { mandateId: mandate.id },
    );
    const firstStage = stages[0] || null;

    const application = await this.prisma
      .$transaction(async (tx) => {
        if (existingCandidate) {
          const changes: Prisma.CandidateUpdateInput = {
            ...(resumeKey && !holdResume ? { resumeUrl: resumeKey } : {}),
            ...(dto.phone?.trim() && !existingCandidate.phone ? { phone: dto.phone.trim() } : {}),
            ...(notes && notes !== existingCandidate.notes ? { notes } : {}),
            ...buildCandidateBackgroundPatch(existingCandidate, dto),
          };
          if (Object.keys(changes).length > 0) {
            await tx.candidate.update({ where: { id: candidateId }, data: changes });
          }
        } else {
          await tx.candidate.create({
            data: {
              id: candidateId,
              orgId: mandate.orgId,
              name,
              email,
              phone: dto.phone?.trim() || null,
              source: CandidateSource[mapUtmToCandidateSource(dto.utmSource)],
              ...(resumeKey ? { resumeUrl: resumeKey } : {}),
              ...(notes ? { notes } : {}),
              ...buildCandidateBackgroundPatch({}, dto),
            },
          });
        }
        return saveApplication(tx, {
          candidateId,
          hiringPlanId: backingPlanId,
          mandateId: mandate.id,
          candidateProfileId: null,
          currentStageId: firstStage?.id ?? null,
          sourceType: 'DIRECT_APPLICATION',
          coverLetter: dto.coverLetter?.trim() || null,
          status: 'ACTIVE',
          ...confirmation?.fields,
          ...(holdResume ? { guestResumeUrl: resumeKey } : {}),
        });
      })
      .catch(async (err: any) => {
        // Nothing was saved, so don't leave the resume behind in storage
        if (resumeKey) await this.fileUpload?.deleteFile(resumeKey).catch(() => undefined);
        if (err?.code === 'P2002') {
          throw new ConflictException(params.duplicateMessage);
        }
        throw err;
      });

    let aiScoringQueued = false;
    if (this.queue && resumeKey) {
      aiScoringQueued = true;
      await this.queue
        .enqueue('resume-score-one', {
          applicationId: application.id,
          candidateId,
          hiringPlanId: backingPlanId,
          candidateName: name,
          resumeKey,
        })
        .catch((err) => {
          aiScoringQueued = false;
          this.logger.warn(
            `Failed to enqueue resume scoring for mandate application: ${err.message}`,
          );
        });
    }

    return {
      applicationId: application.id,
      candidateId,
      aiScoringQueued,
      ...(confirmation ? { confirmToken: confirmation.token } : {}),
    };
  }

  /**
   * Public guest direct-apply for a shareable mandate (no Auth0 login required).
   */
  async applyToPublicMandate(
    idOrSlug: string,
    dto: SubmitApplicationDto,
    file?: Express.Multer.File,
  ): Promise<{ message: string; applicationId: string }> {
    if (dto.website && dto.website.trim().length > 0) {
      this.logger.debug('Ignored mandate guest apply (honeypot filled)');
      return {
        message: 'Application submitted successfully',
        applicationId: '',
      };
    }

    if (!file) {
      throw new BadRequestException('Resume file is required');
    }
    this.validateResumeFile(file);

    const mandate = await this.queryPublicMandate(idOrSlug, PUBLIC_MANDATE_SELECT);

    if (mandate.status !== 'ACTIVE') {
      throw new BadRequestException(
        'This position is no longer accepting applications.',
      );
    }
    if (isDeadlineOver(mandate.applicationDeadline)) {
      throw new BadRequestException(
        'The application deadline for this position has passed.',
      );
    }
    if (mandate.acceptsDirectApply === false) {
      throw new BadRequestException(
        'This position only accepts talent scout referrals.',
      );
    }

    const result = await this.upsertCandidateAndCreateApplication({
      mandate,
      dto,
      file,
      isGuest: true,
      duplicateMessage: 'You have already applied to this position.',
    });

    // The reply is the same whether or not the email has an account; only the inbox sees the link
    void this.emailService
      ?.sendApplicationConfirmation?.({
        toEmail: dto.email.trim().toLowerCase(),
        candidateName: dto.name.trim(),
        companyName:
          resolvePublicEmployer(mandate as any)?.name || 'the hiring team',
        mandateTitle: mandate.title,
        confirmToken: result.confirmToken,
      })
      ?.catch((err) =>
        this.logger.warn(
          `Failed to send application confirmation email: ${err?.message || err}`,
        ),
      );

    return {
      message: 'Application submitted successfully',
      applicationId: result.applicationId,
    };
  }

  /**
   * Company manual intake: add an applicant (e.g. from LinkedIn Easy Apply or DM)
   * directly into Stage 1 of a Mandate's pipeline with optional resume AI scoring.
   */
  async addCandidateToMandate(
    orgId: string,
    mandateId: string,
    dto: AddMandateCandidateDto,
    file?: Express.Multer.File,
  ): Promise<{
    message: string;
    applicationId: string;
    candidateId: string;
    aiScoringQueued: boolean;
  }> {
    const mandate = await this.findOwnMandate(orgId, mandateId);

    if (mandate.status === 'CLOSED' || mandate.status === 'FILLED') {
      throw new BadRequestException(
        'Cannot add candidates to a closed or filled mandate.',
      );
    }

    if (dto.linkedinUrl?.trim() && !sanitizeLinkedinUrl(dto.linkedinUrl)) {
      throw new BadRequestException(
        'Please enter a valid LinkedIn profile URL (for example https://www.linkedin.com/in/username).',
      );
    }

    if (file) {
      this.validateResumeFile(file);
    }

    const result = await this.upsertCandidateAndCreateApplication({
      mandate,
      dto: {
        name: dto.name,
        email: dto.email,
        phone: dto.phone,
        currentRole: dto.currentRole,
        currentCompany: dto.currentCompany,
        experienceYears: dto.experienceYears,
        linkedinUrl: dto.linkedinUrl,
        utmSource: dto.sourceChannel || 'linkedin_easy_apply',
        utmMedium: 'manual_intake',
        utmCampaign: 'mandate_kanban',
      },
      file,
      extraNote: dto.notes,
      isGuest: false,
      duplicateMessage:
        'This candidate is already in the pipeline for this mandate.',
      claimConflictMessage:
        'This candidate is currently under an active Talent Scout referral claim for this mandate.',
    });

    return {
      message: 'Candidate added to pipeline',
      ...result,
    };
  }

  // ── Recruiter: Discovery ────────────────────────────────────────

  async discover(
    recruiterId: string,
    filter: FilterMandateDto,
    viewerIsDemo = false,
  ): Promise<PaginatedResult<Mandate & { isJoined: boolean }>> {
    await this.autoCloseExpiredMandates();
    const where = this.buildWhereClause(filter);
    where.status = 'ACTIVE';
    // Scouts keep the roles they already work on, e.g. one that became invite-only later.
    const visible: Prisma.MandateWhereInput = {
      OR: [
        listedMandateWhere(viewerIsDemo),
        ...(recruiterId
          ? [{ participations: { some: { recruiterId, status: 'ACTIVE' as const } } }]
          : []),
      ],
    };
    const beforeDeadline: Prisma.MandateWhereInput = {
      OR: [
        { applicationDeadline: null },
        { applicationDeadline: { gte: new Date() } },
      ],
    };
    where.AND = Array.isArray(where.AND)
      ? [...where.AND, visible, beforeDeadline]
      : [visible, beforeDeadline];
    const page = filter.page ?? 1;
    const limit = Math.min(filter.limit ?? 20, 100);
    const skip = (page - 1) * limit;

    const [mandates, total, joinedMandateIds] = await Promise.all([
      this.prisma.mandate.findMany({
        where,
        skip,
        take: limit,
        orderBy: this.resolveOrderBy(filter.sortBy, filter.sortOrder, 'publishedAt'),
        select: {
          id: true,
          orgId: true,
          publicSlug: true,
          title: true,
          department: true,
          description: true,
          requiredExperience: true,
          educationRequirement: true,
          mandatorySkills: true,
          preferredSkills: true,
          numberOfOpenings: true,
          location: true,
          workModel: true,
          employmentType: true,
          compensationMin: true,
          compensationMax: true,
          currency: true,
          noticePeriodPref: true,
          interviewProcess: true,
          expectedTimeline: true,
          applicationDeadline: true,
          acceptsDirectApply: true,
          acceptsReferrals: true,
          participationType: true,
          referralRewardAmount: true,
          referralRewardType: true,
          ownershipPeriodDays: true,
          status: true,
          publishedAt: true,
          createdAt: true,
          updatedAt: true,
          ...MANDATE_PUBLIC_EMPLOYER_SELECT,
          _count: { select: { referrals: true, participations: true } },
        },
      }),
      this.prisma.mandate.count({ where }),
      this.prisma.mandateParticipation.findMany({
        where: { recruiterId, status: 'ACTIVE' },
        select: { mandateId: true },
      }),
    ]);

    const joinedSet = new Set(joinedMandateIds.map((p) => p.mandateId));

    return {
      data: mandates.map((m) => ({
        ...sanitizeMandateEmployer(m),
        isJoined: joinedSet.has(m.id),
      })) as any,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        hasNextPage: skip + limit < total,
        hasPreviousPage: page > 1,
      },
    };
  }

  async findByRecruiter(
    recruiterId: string,
    filter: FilterMandateDto,
  ): Promise<PaginatedResult<Mandate>> {
    const page = filter.page ?? 1;
    const limit = Math.min(filter.limit ?? 20, 100);
    const skip = (page - 1) * limit;

    const participationWhere: Prisma.MandateParticipationWhereInput = {
      recruiterId,
      status: 'ACTIVE',
    };

    const [participations, total] = await Promise.all([
      this.prisma.mandateParticipation.findMany({
        where: participationWhere,
        skip,
        take: limit,
        orderBy: { joinedAt: 'desc' },
        include: {
          mandate: {
            select: {
              id: true,
              orgId: true,
              publicSlug: true,
              title: true,
              department: true,
              description: true,
              requiredExperience: true,
              educationRequirement: true,
              mandatorySkills: true,
              preferredSkills: true,
              numberOfOpenings: true,
              location: true,
              workModel: true,
              employmentType: true,
              compensationMin: true,
              compensationMax: true,
              currency: true,
              applicationDeadline: true,
              acceptsDirectApply: true,
              acceptsReferrals: true,
              participationType: true,
              referralRewardAmount: true,
              referralRewardType: true,
              ownershipPeriodDays: true,
              status: true,
              publishedAt: true,
              createdAt: true,
              updatedAt: true,
              ...MANDATE_PUBLIC_EMPLOYER_SELECT,
              _count: { select: { referrals: true } },
            },
          },
        },
      }),
      this.prisma.mandateParticipation.count({ where: participationWhere }),
    ]);

    return {
      data: participations.map((p) => sanitizeMandateEmployer(p.mandate)) as any,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        hasNextPage: skip + limit < total,
        hasPreviousPage: page > 1,
      },
    };
  }

  // ── Recruiter: Participation ────────────────────────────────────

  async joinMandate(recruiterId: string, mandateId: string) {
    const mandate = await this.prisma.mandate.findUnique({
      where: { id: mandateId },
    });

    if (!mandate) throw new NotFoundException('Mandate not found.');
    if (mandate.status !== 'ACTIVE')
      throw new BadRequestException('Can only join ACTIVE mandates.');
    if (!mandate.acceptsReferrals) {
      throw new BadRequestException(
        'This mandate is not currently accepting talent scout referrals.',
      );
    }
    if (isDeadlineOver(mandate.applicationDeadline)) {
      throw new BadRequestException(
        'The application deadline for this mandate has passed.',
      );
    }
    if (mandate.participationType === 'INVITE_ONLY') {
      throw new ForbiddenException(
        'This mandate is invite-only. Please contact the company to be invited.',
      );
    }

    const existing = await this.prisma.mandateParticipation.findUnique({
      where: { mandateId_recruiterId: { mandateId, recruiterId } },
    });

    if (existing) {
      if (existing.status === 'ACTIVE')
        throw new ConflictException('You are already working on this mandate.');
      // Re-activate if previously left
      return this.prisma.mandateParticipation.update({
        where: { id: existing.id },
        data: { status: 'ACTIVE', joinedAt: new Date() },
      });
    }

    return this.prisma.mandateParticipation.create({
      data: { mandateId, recruiterId, status: 'ACTIVE' },
    });
  }

  async leaveMandate(recruiterId: string, mandateId: string): Promise<void> {
    const participation = await this.prisma.mandateParticipation.findUnique({
      where: { mandateId_recruiterId: { mandateId, recruiterId } },
    });

    if (!participation)
      throw new NotFoundException('You are not participating in this mandate.');

    await this.prisma.mandateParticipation.update({
      where: { id: participation.id },
      data: { status: 'LEFT' },
    });
  }

  async getParticipants(orgId: string, mandateId: string) {
    await this.findOwnMandate(orgId, mandateId);

    return this.prisma.mandateParticipation.findMany({
      where: { mandateId, status: 'ACTIVE' },
      include: {
        recruiter: {
          select: {
            id: true,
            name: true,
            email: true,
            headline: true,
            specializations: true,
            isVerified: true,
            _count: { select: { referrals: true } },
          },
        },
      },
      orderBy: { joinedAt: 'asc' },
    });
  }

  // ── Internal helper ────────────────────────────────────────────

  private async findOwnMandate(orgId: string, id: string) {
    const mandate = await this.prisma.mandate.findFirst({
      where: { id, orgId },
      include: MANDATE_INTERNAL_EMPLOYER_INCLUDE,
    });

    if (!mandate)
      throw new NotFoundException(
        'Mandate not found or you do not have access.',
      );
    return mandate;
  }

  // ── Company: Pipeline Kanban ────────────────────────────────────

  private static readonly MANDATE_PIPELINE_NOTE_PREFIX = '[MANDATE_PIPELINE:';

  private buildMandatePipelineNote(mandateId: string): string {
    return `${MandatesService.MANDATE_PIPELINE_NOTE_PREFIX}${mandateId}]`;
  }

  private resolveStageForReferralStatus(
    stages: Array<{ id: string; name: string; stageOrder: number; stageType: string }>,
    referralStatus: string,
  ) {
    if (!stages.length) return null;
    const ordered = [...stages].sort((a, b) => a.stageOrder - b.stageOrder);
    const byOrder = (idx: number) => ordered[Math.min(idx, ordered.length - 1)];

    switch (referralStatus) {
      case 'ACTIVATED':
      case 'UNDER_REVIEW':
        return byOrder(1);
      case 'SHORTLISTED':
        return byOrder(2);
      case 'INTERVIEW':
        return byOrder(3);
      case 'SELECTED':
      case 'HIRED':
        return ordered.find((s) => s.stageType === 'OFFER') || byOrder(4);
      case 'CANDIDATE_ACCEPTED':
      default:
        return byOrder(0);
    }
  }

  async ensureMandatePipelineSetup(orgId: string, mandateId: string) {
    const lockKey = `${orgId}:${mandateId}`;
    const existingLock = this.pipelineSetupLocks.get(lockKey);
    if (existingLock) {
      return existingLock;
    }

    const promise = this.runMandatePipelineSetup(orgId, mandateId).finally(
      () => {
        if (this.pipelineSetupLocks.get(lockKey) === promise) {
          this.pipelineSetupLocks.delete(lockKey);
        }
      },
    );
    this.pipelineSetupLocks.set(lockKey, promise);
    return promise;
  }

  private async runMandatePipelineSetup(orgId: string, mandateId: string) {
    const mandate = await this.findOwnMandate(orgId, mandateId);

    let stages = await this.prisma.pipelineStage.findMany({
      where: { mandateId },
      orderBy: [{ stageOrder: 'asc' }, { createdAt: 'asc' }],
    });

    if (stages.length > 0) {
      stages = await this.dedupeMandateStages(mandateId, stages);
    }

    let backingPlanId = stages[0]?.hiringPlanId;

    if (!backingPlanId) {
      const noteMarker = this.buildMandatePipelineNote(mandate.id);
      let backingPlan = await this.prisma.hiringPlan.findFirst({
        where: { orgId, notes: noteMarker },
        select: { id: true },
      });

      if (!backingPlan) {
        let orgUser = await this.prisma.user.findFirst({
          where: { orgId },
          select: { id: true },
        });
        if (!orgUser) {
          orgUser = await this.prisma.user.create({
            data: {
              orgId,
              email: `hiring-${orgId.slice(0, 8)}@questedge.internal`,
              auth0Sub: `internal|system-${orgId.slice(0, 8)}`,
              name: `${(mandate as any).organization?.name || 'Company'} Hiring Lead`,
              role: 'ADMIN',
              userType: 'COMPANY_USER',
            },
            select: { id: true },
          });
        }

        backingPlan = await this.prisma.hiringPlan.create({
          data: {
            orgId,
            title: mandate.title,
            industry: 'Technology',
            department: mandate.department || 'General',
            quarter: Math.floor(new Date().getMonth() / 3) + 1,
            year: new Date().getFullYear(),
            totalRoles: mandate.numberOfOpenings || 1,
            status: 'ACTIVE',
            budgetMin: mandate.compensationMin || 0,
            budgetMax: mandate.compensationMax || 0,
            currency: mandate.currency || 'INR',
            hiringManagerId: orgUser.id,
            reportingManagerName: mandate.hiringManagerName || 'Hiring Manager',
            hodName: mandate.department || 'Department Lead',
            designation: mandate.title,
            notes: noteMarker,
            createdById: orgUser.id,
          },
          select: { id: true },
        });
      }

      backingPlanId = backingPlan.id;
    }

    if (stages.length === 0) {
      const defaults: Array<{ name: string; stageType: any; stageOrder: number; maxDurationDays: number }> = [
        { name: 'Sourced', stageType: 'SCREENING', stageOrder: 1, maxDurationDays: 3 },
        { name: 'Screening', stageType: 'SCREENING', stageOrder: 2, maxDurationDays: 3 },
        { name: 'Shortlisted', stageType: 'TECHNICAL', stageOrder: 3, maxDurationDays: 5 },
        { name: 'Interview', stageType: 'HR', stageOrder: 4, maxDurationDays: 5 },
        { name: 'Offer / Hired', stageType: 'OFFER', stageOrder: 5, maxDurationDays: 7 },
      ];

      await this.prisma.pipelineStage.createMany({
        data: defaults.map((s) => ({
          hiringPlanId: backingPlanId,
          mandateId: mandate.id,
          name: s.name,
          stageType: s.stageType,
          stageOrder: s.stageOrder,
          maxDurationDays: s.maxDurationDays,
          skillsToEvaluate: [],
        })),
      });

      stages = await this.prisma.pipelineStage.findMany({
        where: { mandateId },
        orderBy: [{ stageOrder: 'asc' }, { createdAt: 'asc' }],
      });
      stages = await this.dedupeMandateStages(mandateId, stages);
    }

    return { mandate, backingPlanId, stages };
  }

  private async dedupeMandateStages(mandateId: string, stages: any[]) {
    const groups = new Map<string, any[]>();
    for (const s of stages) {
      const key = `${s.stageOrder}:${(s.name || '').trim().toLowerCase()}`;
      const list = groups.get(key) || [];
      list.push(s);
      groups.set(key, list);
    }

    const dupIdsToDelete: string[] = [];
    for (const group of groups.values()) {
      if (group.length <= 1) continue;
      const canonical = group[0];
      const dupIds = group.slice(1).map((d) => d.id);
      dupIdsToDelete.push(...dupIds);

      await Promise.all([
        this.prisma.candidateApplication?.updateMany?.({
          where: { currentStageId: { in: dupIds } },
          data: { currentStageId: canonical.id },
        }),
        this.prisma.candidateStageHistory?.updateMany?.({
          where: { stageId: { in: dupIds } },
          data: { stageId: canonical.id },
        }),
        this.prisma.interviewFeedback?.updateMany?.({
          where: { stageId: { in: dupIds } },
          data: { stageId: canonical.id },
        }),
        (this.prisma as any).hiringAssessment?.updateMany?.({
          where: { pipelineStageId: { in: dupIds } },
          data: { pipelineStageId: canonical.id },
        }),
        (this.prisma as any).videoInterview?.updateMany?.({
          where: { pipelineStageId: { in: dupIds } },
          data: { pipelineStageId: canonical.id },
        }),
      ]);
    }

    if (dupIdsToDelete.length === 0) {
      return stages;
    }

    await this.prisma.pipelineStage?.deleteMany?.({
      where: { id: { in: dupIdsToDelete } },
    });

    return this.prisma.pipelineStage.findMany({
      where: { mandateId },
      orderBy: [{ stageOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async getStages(orgId: string, mandateId: string) {
    const { stages } = await this.ensureMandatePipelineSetup(orgId, mandateId);
    return stages;
  }

  async getPipeline(orgId: string, mandateId: string) {
    const lockKey = `${orgId}:${mandateId}`;
    const existingSync = this.pipelineSyncLocks.get(lockKey);
    if (existingSync) {
      return existingSync;
    }

    const promise = this.runGetPipeline(orgId, mandateId).finally(() => {
      if (this.pipelineSyncLocks.get(lockKey) === promise) {
        this.pipelineSyncLocks.delete(lockKey);
      }
    });
    this.pipelineSyncLocks.set(lockKey, promise);
    return promise;
  }

  private async runGetPipeline(orgId: string, mandateId: string) {
    const { backingPlanId, stages } = await this.ensureMandatePipelineSetup(
      orgId,
      mandateId,
    );
    const sourcedStage = stages[0];
    const validStageIds = new Set(stages.map((s) => s.id));

    // 1. Reconcile existing applications on this mandate so every application sits on a real Mandate stage
    const existingApps = await this.prisma.candidateApplication.findMany({
      where: { mandateId },
      select: {
        id: true,
        candidateId: true,
        hiringPlanId: true,
        currentStageId: true,
        referralId: true,
        _count: { select: { stageHistory: true } },
      },
    });

    for (const app of existingApps) {
      const updates: any = {};
      if (app.hiringPlanId !== backingPlanId) {
        const collision = await this.prisma.candidateApplication.findUnique({
          where: {
            candidateId_hiringPlanId: {
              candidateId: app.candidateId,
              hiringPlanId: backingPlanId,
            },
          },
          select: { id: true },
        });
        if (!collision) {
          updates.hiringPlanId = backingPlanId;
        }
      }

      if (
        sourcedStage &&
        (!app.currentStageId || !validStageIds.has(app.currentStageId))
      ) {
        updates.currentStageId = sourcedStage.id;
      }

      if (Object.keys(updates).length > 0) {
        await this.prisma.candidateApplication.update({
          where: { id: app.id },
          data: updates,
        });
      }

      const targetHistoryStageId = updates.currentStageId || app.currentStageId;
      if (targetHistoryStageId && app._count.stageHistory === 0) {
        await this.prisma.candidateStageHistory.create({
          data: {
            applicationId: app.id,
            stageId: targetHistoryStageId,
          },
        });
      }
    }

    // 2. Ensure every accepted/progressed referral on this mandate has a linked CandidateApplication
    const activeReferrals = await this.prisma.referral.findMany({
      where: {
        mandateId,
        status: {
          in: [
            'CANDIDATE_ACCEPTED',
            'ACTIVATED',
            'UNDER_REVIEW',
            'SHORTLISTED',
            'INTERVIEW',
            'SELECTED',
            'HIRED',
            'REJECTED',
          ],
        },
        // This copies the candidate into the company's own records
        AND: [CONSENTED_REFERRAL_WHERE],
      },
      include: {
        candidateProfile: true,
        recruiter: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const linkedReferralIds = new Set(
      existingApps.map((a) => a.referralId).filter(Boolean) as string[],
    );

    for (const ref of activeReferrals) {
      if (linkedReferralIds.has(ref.id) || !ref.candidateProfile?.email) {
        continue;
      }

      const cp: any = ref.candidateProfile;
      let legacyCandidate = await this.prisma.candidate.findFirst({
        where: { orgId, email: sameEmail(cp.email) },
      });

      const referralProfileInput = {
        currentRole: cp.currentDesignation ?? undefined,
        currentCompany: cp.currentCompany ?? undefined,
        experienceYears:
          cp.experienceYears !== null && cp.experienceYears !== undefined
            ? Number(cp.experienceYears)
            : undefined,
        expectedCtc:
          cp.expectedCtc !== null && cp.expectedCtc !== undefined
            ? Number(cp.expectedCtc)
            : undefined,
        noticePeriodDays: cp.noticePeriodDays ?? undefined,
        education: formatEducationSummary(cp.education) ?? undefined,
      };

      if (!legacyCandidate) {
        legacyCandidate = await this.prisma.candidate.create({
          data: {
            orgId,
            name: cp.name || 'Candidate',
            email: cp.email,
            phone: cp.phone ?? undefined,
            resumeUrl: cp.resumeUrl ?? undefined,
            source: 'REFERRAL',
            ...buildCandidateBackgroundPatch({}, referralProfileInput),
          },
        });
      } else {
        const backfillPatch = buildCandidateBackgroundPatch(
          legacyCandidate,
          referralProfileInput,
        );
        if (cp.resumeUrl && !legacyCandidate.resumeUrl) {
          backfillPatch.resumeUrl = cp.resumeUrl;
        }
        if (Object.keys(backfillPatch).length > 0) {
          legacyCandidate = await this.prisma.candidate.update({
            where: { id: legacyCandidate.id },
            data: backfillPatch,
          });
        }
      }

      const stageForRef =
        this.resolveStageForReferralStatus(stages, ref.status) || sourcedStage;
      const mappedAppStatus =
        ref.status === 'SELECTED' || ref.status === 'HIRED'
          ? 'SELECTED'
          : ref.status === 'REJECTED'
            ? 'REJECTED'
            : 'ACTIVE';

      const existingPlanApp = await this.prisma.candidateApplication.findUnique({
        where: {
          candidateId_hiringPlanId: {
            candidateId: legacyCandidate.id,
            hiringPlanId: backingPlanId,
          },
        },
      });

      if (existingPlanApp) {
        await this.prisma.candidateApplication.update({
          where: { id: existingPlanApp.id },
          data: {
            referralId: existingPlanApp.referralId || ref.id,
            candidateProfileId: existingPlanApp.candidateProfileId || cp.id,
            currentStageId: existingPlanApp.currentStageId || stageForRef?.id,
          },
        });
      } else {
        const createdApp = await this.prisma.candidateApplication.create({
          data: {
            candidateId: legacyCandidate.id,
            hiringPlanId: backingPlanId,
            mandateId,
            candidateProfileId: cp.id,
            referralId: ref.id,
            sourceType: 'RECRUITER_REFERRAL',
            aiMatchScore: (ref as any).aiMatchScore ?? undefined,
            aiMatchSummary: (ref as any).aiMatchSummary ?? undefined,
            currentStageId: stageForRef?.id,
            status: mappedAppStatus as any,
          },
        });

        if (stageForRef) {
          await this.prisma.candidateStageHistory.create({
            data: {
              applicationId: createdApp.id,
              stageId: stageForRef.id,
            },
          });
        }
      }
    }

    // 3. Return unified Mandate applications enriched with referral & evaluation metadata
    const applications = await this.prisma.candidateApplication.findMany({
      where: { mandateId },
      include: {
        candidate: {
          select: {
            id: true,
            name: true,
            email: true,
            resumeUrl: true,
            currentRole: true,
            currentCompany: true,
            experienceYears: true,
            source: true,
            notes: true,
          },
        },
        candidateProfile: {
          select: {
            id: true,
            name: true,
            email: true,
            headline: true,
            currentDesignation: true,
            currentCompany: true,
            experienceYears: true,
            resumeUrl: true,
          },
        },
        currentStage: {
          select: {
            id: true,
            name: true,
            stageType: true,
            stageOrder: true,
          },
        },
        offer: { select: { id: true, status: true } },
        decision: { select: { id: true, decision: true } },
        _count: { select: { feedbacks: true } },
      },
      orderBy: { appliedAt: 'desc' },
    });

    const referralMap = new Map<string, any>();
    for (const r of activeReferrals) {
      referralMap.set(r.id, r);
    }

    return applications.map((app) => {
      const linkedRef = app.referralId ? referralMap.get(app.referralId) : null;
      const resumeUrl =
        app.candidateProfile?.resumeUrl || app.candidate?.resumeUrl || null;
      const attribution = extractApplicationAttribution(
        (app.candidate as any)?.notes,
        app.mandateId || mandateId,
      );
      const safeCandidate = app.candidate
        ? {
            id: app.candidate.id,
            name: app.candidate.name,
            email: app.candidate.email,
            resumeUrl: app.candidate.resumeUrl,
            currentRole: app.candidate.currentRole,
            currentCompany: app.candidate.currentCompany,
            experienceYears: app.candidate.experienceYears,
            source: (app.candidate as any).source,
          }
        : app.candidate;
      return {
        ...app,
        candidate: safeCandidate,
        candidateId: app.candidateProfileId || app.candidateId,
        legacyCandidateId: app.candidateId,
        resumeUrl,
        isReferral: Boolean(app.referralId),
        channelSource: attribution.utmSource,
        channelLabel: attribution.channelLabel,
        linkedinUrl: attribution.linkedinUrl,
        referral: linkedRef
          ? {
              id: linkedRef.id,
              recruiter: linkedRef.recruiter,
              status: linkedRef.status,
            }
          : null,
        candidateProfile: app.candidateProfile || {
          id: app.candidateId,
          name: app.candidate.name,
          email: app.candidate.email,
          headline:
            [app.candidate.currentRole, app.candidate.currentCompany]
              .filter(Boolean)
              .join(' @ ') || '',
          experienceYears: app.candidate.experienceYears,
          resumeUrl,
        },
        currentStage: app.currentStage || sourcedStage,
      };
    });
  }

  async exportPipelinePdf(
    orgId: string,
    mandateId: string,
    filters?: ExportPipelineDto,
  ): Promise<{ buffer: Buffer; filename: string; count: number }> {
    const mandate = await this.findOwnMandate(orgId, mandateId);
    const stages = await this.getStages(orgId, mandateId);
    const sourcedStage = stages[0];
    const allApps = await this.getPipeline(orgId, mandateId);
    const filteredApps = filterAndSortPipelineApps(
      allApps,
      filters,
      sourcedStage?.id,
    );

    const buffer = await renderMandatePipelinePdfBuffer({
      orgName: (mandate as any).organization?.name || 'Organization',
      mandate: {
        title: mandate.title,
        department: mandate.department,
        location: mandate.location,
        workModel: mandate.workModel,
        status: mandate.status,
        numberOfOpenings: mandate.numberOfOpenings,
      },
      applications: filteredApps,
      totalPipelineCount: allApps.length,
      sourcedStageName: sourcedStage?.name,
      sourcedStageId: sourcedStage?.id,
      filters,
    });

    const filename = buildPipelineReportFilename(
      mandate.title,
      filters?.outcome,
      'pdf',
    );
    return { buffer, filename, count: filteredApps.length };
  }

  // ── Company: Referral Inbox ─────────────────────────────────────

  async getMandateReferrals(orgId: string, mandateId: string) {
    await this.findOwnMandate(orgId, mandateId);

    const referrals = await this.prisma.referral.findMany({
      where: { mandateId },
      include: {
        candidateProfile: {
          select: {
            id: true,
            name: true,
            email: true,
            headline: true,
            currentDesignation: true,
            currentCompany: true,
            experienceYears: true,
            skills: true,
            resumeUrl: true,
            currentLocation: true,
            isProfileComplete: true,
          },
        },
        recruiter: {
          select: {
            id: true,
            name: true,
            headline: true,
            isVerified: true,
          },
        },
        consent: {
          select: {
            id: true,
            status: true,
            requestedAt: true,
            respondedAt: true,
            expiresAt: true,
          },
        },
        claimScope: {
          select: {
            id: true,
            status: true,
            ownershipStartsAt: true,
            ownershipExpiresAt: true,
          },
        },
        reward: {
          select: {
            id: true,
            status: true,
            rewardAmount: true,
            currency: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return referrals.map(maskReferralForCompany);
  }

  async updateReferralStatus(
    orgId: string,
    mandateId: string,
    referralId: string,
    newStatus: string,
    notes?: string,
  ) {
    // Verify the mandate belongs to this org
    await this.findOwnMandate(orgId, mandateId);

    const referral: any = await this.prisma.referral.findFirst({
      where: { id: referralId, mandateId },
      include: {
        mandate: true,
        candidateProfile: {
          include: {
            applications: {
              // Only this referral's offer: the candidate may have others elsewhere
              where: { status: 'SELECTED', referralId },
              include: { offer: { include: { compensation: true } } },
              take: 1,
            },
          },
        },
      },
    });

    if (!referral) {
      throw new NotFoundException('Referral not found for this mandate.');
    }

    // Only allow progressing a referral that the candidate has already accepted
    const allowedStatuses: readonly string[] = UPDATABLE_REFERRAL_STATUSES;

    if (!allowedStatuses.includes(newStatus)) {
      throw new BadRequestException(
        `Invalid status '${newStatus}'. Allowed: ${allowedStatuses.join(', ')}`,
      );
    }

    // F-11: Enforce candidate consent before company can progress referral.
    // Progressing an unconsented, declined, or expired referral is strictly prohibited.
    const eligibleCurrentStatuses = [
      'CANDIDATE_ACCEPTED',
      'ACTIVATED',
      'UNDER_REVIEW',
      'SHORTLISTED',
      'INTERVIEW',
      'SELECTED',
    ];

    if (!eligibleCurrentStatuses.includes(referral.status)) {
      throw new BadRequestException(
        `Cannot update referral status from '${referral.status}'. Candidate must have accepted the referral first.`,
      );
    }

    const updateData: any = {
      status: newStatus as any,
      ...(newStatus === 'ACTIVATED' ? { activatedAt: new Date() } : {}),
    };

    // Creates the pipeline stages if the job has none yet, so it can't run in the transaction
    const { stages } = await this.ensureMandatePipelineSetup(orgId, mandateId);
    const now = new Date();

    // The referral, reward, job and application change together or not at all
    const updated = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.referral.updateMany({
        where: { id: referralId, status: referral.status },
        data: updateData,
      });
      if (count !== 1) {
        throw new ConflictException(
          'Someone else just updated this referral. Please refresh the page and try again.',
        );
      }
      if (isHiredStatus(newStatus)) {
        await this.requestReward(tx, orgId, referral, newStatus, now, notes);
        if (newStatus === 'HIRED') await this.fillMandateIfComplete(tx, referral.mandate, now);
      } else if (isHiredStatus(referral.status)) {
        const reversed = await reverseRewardForDeselection(tx, referralId);
        if (reversed) {
          this.logger.log(`Reward for referral ${referralId} is no longer due: moved to ${newStatus}`);
        }
      }
      await this.syncReferralApplication(tx, mandateId, referralId, stages, newStatus);
      return tx.referral.findUniqueOrThrow({
        where: { id: referralId },
        include: {
          recruiter: { select: { email: true, name: true, auth0Sub: true } },
          candidateProfile: { select: { name: true } },
          mandate: { select: { title: true } },
        },
      });
    });

    this.emailService
      .sendReferralStatusUpdate({
        toEmail: updated.recruiter.email,
        recruiterName: updated.recruiter.name,
        candidateName: updated.candidateProfile.name,
        mandateTitle: updated.mandate.title,
        newStatus,
      })
      .catch((err) =>
        console.error('Failed to send referral status email', err),
      );

    if (updated.recruiter?.auth0Sub) {
      await this.notifications.create({
        userId: updated.recruiter.auth0Sub,
        orgId,
        type: 'REFERRAL_STATUS_UPDATED',
        title: 'Referral Status Updated',
        body: `${updated.candidateProfile.name}'s referral for ${updated.mandate.title} has moved to ${newStatus}.`,
        entityType: 'REFERRAL',
        entityId: referralId,
        actionUrl: `/recruiter/dashboard`,
      });
    }

    await this.notifyCandidateReferralStatus(orgId, referralId, newStatus);

    return updated;
  }

  /** Asks for the scout's reward to be approved, now that their candidate is selected or hired. */
  private async requestReward(
    tx: Prisma.TransactionClient,
    orgId: string,
    referral: any,
    newStatus: string,
    now: Date,
    notes?: string,
  ): Promise<void> {
    const terms = withAgreedReward(referral, referral.mandate);
    const actualSalary = getHiredAnnualSalary(
      referral.candidateProfile?.applications?.[0]?.offer?.compensation,
      terms?.currency,
    );
    const rewardAmount = calculateReferralReward(terms, actualSalary);
    const existingReward = await tx.rewardTracking.findUnique({
      where: { referralId: referral.id },
    });

    if (!existingReward) {
      await tx.rewardTracking.create({
        data: {
          referralId: referral.id,
          recruiterId: referral.recruiterId,
          mandateId: referral.mandateId,
          orgId,
          rewardAmount,
          currency: terms?.currency || 'INR',
          status: 'PENDING_APPROVAL',
          eligibleAt: now,
          ...(newStatus === 'HIRED' ? { hiredAt: now } : {}),
          ...(notes ? { notes } : {}),
        },
      });
      return;
    }
    // The status is checked in the write itself, so a reward approved,
    // paid or disputed in the meantime is left alone
    await tx.rewardTracking.updateMany({
      where: {
        id: existingReward.id,
        status: { in: ['POTENTIAL', 'PENDING_APPROVAL'] },
      },
      data: {
        status: 'PENDING_APPROVAL',
        rewardAmount,
        eligibleAt: existingReward.eligibleAt || now,
        ...(newStatus === 'HIRED' ? { hiredAt: existingReward.hiredAt || now } : {}),
        ...(notes ? { notes } : {}),
      },
    });
  }

  private async fillMandateIfComplete(
    tx: Prisma.TransactionClient,
    mandate: { id: string; status: MandateStatus; numberOfOpenings: number | null } | null,
    now: Date,
  ): Promise<void> {
    if (!mandate || mandate.status === MandateStatus.FILLED) return;
    const hiredCount = await tx.referral.count({
      where: { mandateId: mandate.id, status: 'HIRED' },
    });
    if (hiredCount >= (mandate.numberOfOpenings || 1)) {
      await tx.mandate.update({
        where: { id: mandate.id },
        data: { status: MandateStatus.FILLED, filledAt: now },
      });
    }
  }

  private async notifyCandidateReferralStatus(
    orgId: string,
    referralId: string,
    newStatus: string,
  ) {
    try {
      const ref = await this.prisma.referral.findUnique({
        where: { id: referralId },
        include: {
          candidateProfile: { select: { id: true, email: true, name: true } },
          mandate: {
            select: {
              orgId: true,
              title: true,
              ...MANDATE_PUBLIC_EMPLOYER_SELECT,
            },
          },
        },
      });
      const email = ref?.candidateProfile?.email;
      const cpId = ref?.candidateProfile?.id;
      if (!email || !cpId) return;

      const roleTitle = ref?.mandate?.title || 'the role';
      const orgName =
        resolvePublicEmployer(ref?.mandate as any)?.name ||
        ref?.mandate?.organization?.name ||
        'the hiring team';
      const isSelected = newStatus === 'SELECTED' || newStatus === 'HIRED';
      const statusText = newStatus.replace(/_/g, ' ').toLowerCase();

      await Promise.resolve(
        this.notifications.create({
          userId: cpId,
          orgId,
          type: isSelected ? 'DECISION_SELECTED' : 'PIPELINE_STAGE_MOVED',
          title: isSelected
            ? `Congratulations! Selected for ${roleTitle}`
            : `Application Update: ${roleTitle}`,
          body: isSelected
            ? `${orgName} has selected you for ${roleTitle}. Visit your Candidate Portal for next steps.`
            : `Your referred application for ${roleTitle} at ${orgName} moved to ${statusText}.`,
          entityType: 'REFERRAL',
          entityId: referralId,
          actionUrl: '/candidate/applications',
          toEmail: email,
        }),
      );
    } catch {
      // Non-blocking notification helper
    }
  }

  /** Moves the referral's application to the matching stage and status. */
  private async syncReferralApplication(
    tx: Prisma.TransactionClient,
    mandateId: string,
    referralId: string,
    stages: any[],
    newStatus: string,
  ): Promise<void> {
    const linkedApp = await tx.candidateApplication.findFirst({
      where: { referralId, mandateId },
    });
    if (!linkedApp) return;
    const targetStage = this.resolveStageForReferralStatus(stages, newStatus);
    const changesStage = targetStage && linkedApp.currentStageId !== targetStage.id;
    const nextAppStatus = isHiredStatus(newStatus)
      ? 'SELECTED'
      : newStatus === 'REJECTED'
        ? 'REJECTED'
        : 'ACTIVE';

    if (changesStage && linkedApp.currentStageId) {
      await tx.candidateStageHistory.updateMany({
        where: {
          applicationId: linkedApp.id,
          stageId: linkedApp.currentStageId,
          exitedAt: null,
        },
        data: {
          exitedAt: new Date(),
          outcome: nextAppStatus === 'REJECTED' ? 'REJECTED' : 'PASSED',
        },
      });
      await tx.candidateStageHistory.create({
        data: { applicationId: linkedApp.id, stageId: targetStage.id },
      });
    }

    await tx.candidateApplication.update({
      where: { id: linkedApp.id },
      data: {
        status: nextAppStatus,
        ...(changesStage
          ? { currentStageId: targetStage.id, stageEnteredAt: new Date() }
          : {}),
        completedAt: nextAppStatus === 'ACTIVE' ? null : new Date(),
      },
    });
    await countFilledRole(tx, linkedApp.hiringPlanId, {
      from: linkedApp.status,
      to: nextAppStatus,
    });
  }

  async assertReferralInMandateOrg(
    orgId: string,
    mandateId: string,
    referralId: string,
  ) {
    const referral = await this.prisma.referral.findFirst({
      where: {
        id: referralId,
        mandateId,
        mandate: { orgId },
      },
      select: { id: true, status: true, consent: { select: { status: true } } },
    });
    if (!referral) {
      throw new NotFoundException('Referral not found in this mandate');
    }
    if (!hasCandidateConsent(referral)) {
      throw new BadRequestException('The candidate has not accepted this referral yet.');
    }
    return referral;
  }
}

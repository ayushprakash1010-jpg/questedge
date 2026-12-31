import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClientCompany, ClientCompanyKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { companyNameKey } from '../../common/company-name';
import {
  MANDATE_INTERNAL_EMPLOYER_INCLUDE,
  normalizeOrganizationWebsite,
  trimNullableOrgField,
} from '../../common/organization-profile';
import {
  checkPublicMandateContent,
  PublicContentReport,
} from '../../common/public-content-guard';
import {
  CreateClientCompanyDto,
  UpdateClientCompanyDto,
} from './dto/client-company.dto';

const LIST_INCLUDE = {
  parent: { select: { id: true, name: true, kind: true } },
  _count: { select: { clientMandates: true, agencyMandates: true } },
} satisfies Prisma.ClientCompanyInclude;

/** Filled in on the kept record when it has nothing there, never replaced. */
const FILLED_ON_MERGE = [
  'industry',
  'description',
  'website',
  'location',
  'companySize',
  'internalCode',
] as const;

/** The kept record's notes, then what the duplicate had that would otherwise be lost. */
function mergedNotes(kept: ClientCompany, duplicate: ClientCompany, filled: Partial<ClientCompany>) {
  const contact = [duplicate.contactName, duplicate.contactPhone, duplicate.contactEmail];
  const keptContact = [kept.contactName, kept.contactPhone, kept.contactEmail];
  const extra = [
    duplicate.internalCode &&
    duplicate.internalCode !== (filled.internalCode ?? kept.internalCode)
      ? `Internal code: ${duplicate.internalCode}`
      : null,
    // Contacts are filled in as a whole, so a name never ends up with someone else's number
    !('contactName' in filled) && contact.some((part, i) => part && part !== keptContact[i])
      ? `Contact: ${contact.filter(Boolean).join(', ')}`
      : null,
    duplicate.internalNotes?.trim() || null,
  ].filter((line): line is string => Boolean(line) && !kept.internalNotes?.includes(line!));
  if (extra.length === 0) return kept.internalNotes;
  return [kept.internalNotes?.trim(), [`From "${duplicate.name}":`, ...extra].join('\n')]
    .filter(Boolean)
    .join('\n\n');
}

@Injectable()
export class ClientCompaniesService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertValidParent(
    orgId: string,
    parentId?: string | null,
    selfId?: string,
  ): Promise<string | null | undefined> {
    if (parentId === undefined) return undefined;
    if (parentId === null || parentId === '') return null;
    if (selfId && parentId === selfId) {
      throw new BadRequestException('A company cannot be its own parent agency.');
    }
    const parent = await this.prisma.clientCompany.findFirst({
      where: { id: parentId, orgId, kind: ClientCompanyKind.PARTNER_AGENCY },
      select: { id: true },
    });
    if (!parent) {
      throw new BadRequestException(
        'Selected parent partner agency does not exist in your organization.',
      );
    }
    return parent.id;
  }

  /**
   * A client's name and description appear on its live, non-hidden jobs as soon as they are
   * saved, so an edit gets the same check as the job text itself.
   */
  private async assertSafeOnLiveJobs(orgId: string, client: ClientCompany) {
    await this.assertNoLiveJobShows(
      checkPublicMandateContent({ hideClientIdentity: false, clientCompany: client }),
      { orgId, clientCompanyId: client.id, hideClientIdentity: false },
    );
  }

  /** An agency's name is the "Posted via" badge, which also shows on jobs that hide the client. */
  private async assertSafeAsPostedVia(orgId: string, agency: ClientCompany) {
    await this.assertNoLiveJobShows(
      checkPublicMandateContent({
        hideClientIdentity: false,
        partnerAgency: agency,
        showPostedVia: true,
      }),
      { orgId, partnerAgencyId: agency.id, showPostedVia: true },
    );
  }

  private async assertNoLiveJobShows(
    { blockers }: PublicContentReport,
    jobs: Prisma.MandateWhereInput,
  ) {
    if (blockers.length === 0) return;
    const liveJobs = await this.prisma.mandate.count({
      where: { ...jobs, status: { not: 'DRAFT' } },
    });
    if (liveJobs === 0) return;
    throw new BadRequestException(
      `Changes not saved. Candidates and scouts would see internal details: ${blockers
        .map((issue) => issue.message)
        .join(' ')}`,
    );
  }

  async list(
    orgId: string,
    opts?: {
      kind?: ClientCompanyKind;
      parentId?: string;
      includeInactive?: boolean;
    },
  ) {
    return this.prisma.clientCompany.findMany({
      where: {
        orgId,
        ...(opts?.kind ? { kind: opts.kind } : {}),
        ...(opts?.parentId ? { parentId: opts.parentId } : {}),
        ...(opts?.includeInactive ? {} : { isActive: true }),
      },
      include: LIST_INCLUDE,
      orderBy: [{ kind: 'asc' }, { name: 'asc' }],
    });
  }

  /**
   * Saved companies of the same kind with the same name, however it's typed. Inactive ones count,
   * because reactivating one is better than adding it again. This only warns: two companies can
   * really share a name, so nothing stops the user from saving.
   */
  async findSimilar(
    orgId: string,
    { name, kind, excludeId }: { name: string; kind?: ClientCompanyKind; excludeId?: string },
  ) {
    const key = companyNameKey(name);
    if (!key) return [];
    const saved = await this.prisma.clientCompany.findMany({
      where: {
        orgId,
        kind: kind ?? ClientCompanyKind.CLIENT_COMPANY,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: {
        id: true,
        kind: true,
        parentId: true,
        name: true,
        location: true,
        internalCode: true,
        isActive: true,
        ...LIST_INCLUDE,
      },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    });
    return saved.filter((company) => companyNameKey(company.name) === key);
  }

  /**
   * Merges a duplicate into the record that is kept: its jobs and clients move over, blanks on the
   * kept record are filled in, its notes are added to the kept notes, and it is deactivated.
   * Nothing is deleted, so the duplicate's own details can still be looked up.
   */
  async merge(orgId: string, userId: string, keptId: string, duplicateId: string) {
    if (keptId === duplicateId) {
      throw new BadRequestException('Choose two different companies to merge.');
    }
    return this.prisma.$transaction(
      async (tx) => {
        const both = { id: { in: [keptId, duplicateId] }, orgId };
        // Locks both rows, so two merges of the same pair can't run at once
        await tx.clientCompany.updateMany({ where: both, data: { updatedAt: new Date() } });
        const found = await tx.clientCompany.findMany({ where: both });
        const kept = found.find((company) => company.id === keptId);
        const duplicate = found.find((company) => company.id === duplicateId);
        if (!kept || !duplicate) throw new NotFoundException('Client company not found.');
        if (kept.kind !== duplicate.kind) {
          throw new BadRequestException('A client company and a partner agency can’t be merged.');
        }
        if (!kept.isActive) {
          throw new BadRequestException(
            `"${kept.name}" is inactive. Reactivate it first, or keep the other one.`,
          );
        }

        const filled: Partial<ClientCompany> = {};
        for (const field of FILLED_ON_MERGE) {
          if (!kept[field]?.trim() && duplicate[field]?.trim()) filled[field] = duplicate[field];
        }
        if (!kept.contactName && !kept.contactPhone && !kept.contactEmail) {
          filled.contactName = duplicate.contactName;
          filled.contactPhone = duplicate.contactPhone;
          filled.contactEmail = duplicate.contactEmail;
        }
        // Records made before parents were checked can point at each other
        const parentId = kept.parentId === duplicateId ? null : kept.parentId;
        filled.parentId = parentId ?? (duplicate.parentId === keptId ? null : duplicate.parentId);
        filled.internalNotes = mergedNotes(kept, duplicate, filled);

        await this.assertJobsStaySafe(tx, orgId, { ...kept, ...filled }, duplicateId);

        const [clientJobs, agencyJobs, clients] = [
          await tx.mandate.updateMany({
            where: { orgId, clientCompanyId: duplicateId },
            data: { clientCompanyId: keptId },
          }),
          await tx.mandate.updateMany({
            where: { orgId, partnerAgencyId: duplicateId },
            data: { partnerAgencyId: keptId },
          }),
          await tx.clientCompany.updateMany({
            where: { orgId, parentId: duplicateId, id: { not: keptId } },
            data: { parentId: keptId },
          }),
        ];
        await tx.clientCompany.update({
          where: { id: duplicateId },
          data: { isActive: false },
        });
        const saved = await tx.clientCompany.update({
          where: { id: keptId },
          data: filled,
          include: LIST_INCLUDE,
        });
        const movedJobs = clientJobs.count + agencyJobs.count;
        await tx.auditLog.create({
          data: {
            orgId,
            userId,
            action: 'CLIENT_COMPANY_MERGED',
            entityType: 'ClientCompany',
            entityId: keptId,
            changes: { duplicateId, movedJobs, movedClients: clients.count },
          },
        });
        return { ...saved, mergedId: duplicateId, movedJobs };
      },
      { timeout: 20_000 },
    );
  }

  /**
   * Every published job of either company shows the kept record after a merge. Stops the merge when
   * that would put internal details in front of candidates that weren't there before.
   */
  private async assertJobsStaySafe(
    tx: Prisma.TransactionClient,
    orgId: string,
    merged: ClientCompany,
    duplicateId: string,
  ) {
    const pair = { in: [merged.id, duplicateId] };
    const jobs = await tx.mandate.findMany({
      where: {
        orgId,
        status: { not: 'DRAFT' },
        OR: [{ clientCompanyId: pair }, { partnerAgencyId: pair }],
      },
      include: MANDATE_INTERNAL_EMPLOYER_INCLUDE,
    });
    const isMerged = (id?: string | null) => id === merged.id || id === duplicateId;
    for (const job of jobs) {
      const known = checkPublicMandateContent(job).blockers.map((issue) => issue.message);
      const { blockers } = checkPublicMandateContent({
        ...job,
        clientCompany: isMerged(job.clientCompanyId) ? merged : job.clientCompany,
        partnerAgency: isMerged(job.partnerAgencyId) ? merged : job.partnerAgency,
      });
      const added = blockers.filter((issue) => !known.includes(issue.message));
      if (added.length === 0) continue;
      throw new BadRequestException(
        `Not merged. On the job "${job.title}", candidates and scouts would see internal details: ${added
          .map((issue) => issue.message)
          .join(' ')}`,
      );
    }
  }

  async create(orgId: string, dto: CreateClientCompanyDto) {
    const name = dto.name?.trim();
    if (!name) {
      throw new BadRequestException('Company name is required.');
    }
    const kind = dto.kind ?? ClientCompanyKind.CLIENT_COMPANY;
    const parentId =
      kind === ClientCompanyKind.PARTNER_AGENCY
        ? null
        : (await this.assertValidParent(orgId, dto.parentId)) ?? null;

    const possibleDuplicates = await this.findSimilar(orgId, { name, kind });
    const created = await this.prisma.clientCompany.create({
      data: {
        orgId,
        kind,
        parentId,
        name,
        industry: trimNullableOrgField(dto.industry) ?? null,
        description: trimNullableOrgField(dto.description) ?? null,
        website: normalizeOrganizationWebsite(dto.website) ?? null,
        location: trimNullableOrgField(dto.location) ?? null,
        companySize: trimNullableOrgField(dto.companySize) ?? null,
        internalCode: trimNullableOrgField(dto.internalCode) ?? null,
        contactName: trimNullableOrgField(dto.contactName) ?? null,
        contactEmail: trimNullableOrgField(dto.contactEmail) ?? null,
        contactPhone: trimNullableOrgField(dto.contactPhone) ?? null,
        internalNotes: trimNullableOrgField(dto.internalNotes) ?? null,
      },
      include: {
        parent: { select: { id: true, name: true, kind: true } },
      },
    });
    return { ...created, possibleDuplicates };
  }

  async update(orgId: string, id: string, dto: UpdateClientCompanyDto) {
    const existing = await this.prisma.clientCompany.findFirst({
      where: { id, orgId },
    });
    if (!existing) {
      throw new NotFoundException('Client company not found.');
    }

    const nextKind = dto.kind ?? existing.kind;
    if (dto.name !== undefined && !dto.name.trim()) {
      throw new BadRequestException('Company name cannot be empty.');
    }

    const parentId =
      nextKind === ClientCompanyKind.PARTNER_AGENCY
        ? null
        : await this.assertValidParent(orgId, dto.parentId, id);

    if (dto.name !== undefined || dto.description !== undefined) {
      const changes = Object.fromEntries(
        Object.entries(dto).filter(([, value]) => value !== undefined),
      );
      const edited = { ...existing, ...changes };
      await this.assertSafeOnLiveJobs(orgId, edited);
      if (dto.name !== undefined) await this.assertSafeAsPostedVia(orgId, edited);
    }

    const updated = await this.prisma.clientCompany.update({
      where: { id },
      data: {
        ...(dto.kind !== undefined ? { kind: dto.kind } : {}),
        ...(parentId !== undefined ? { parentId } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.industry !== undefined
          ? { industry: trimNullableOrgField(dto.industry) ?? null }
          : {}),
        ...(dto.description !== undefined
          ? { description: trimNullableOrgField(dto.description) ?? null }
          : {}),
        ...(dto.website !== undefined
          ? { website: normalizeOrganizationWebsite(dto.website) ?? null }
          : {}),
        ...(dto.location !== undefined
          ? { location: trimNullableOrgField(dto.location) ?? null }
          : {}),
        ...(dto.companySize !== undefined
          ? { companySize: trimNullableOrgField(dto.companySize) ?? null }
          : {}),
        ...(dto.internalCode !== undefined
          ? { internalCode: trimNullableOrgField(dto.internalCode) ?? null }
          : {}),
        ...(dto.contactName !== undefined
          ? { contactName: trimNullableOrgField(dto.contactName) ?? null }
          : {}),
        ...(dto.contactEmail !== undefined
          ? { contactEmail: trimNullableOrgField(dto.contactEmail) ?? null }
          : {}),
        ...(dto.contactPhone !== undefined
          ? { contactPhone: trimNullableOrgField(dto.contactPhone) ?? null }
          : {}),
        ...(dto.internalNotes !== undefined
          ? { internalNotes: trimNullableOrgField(dto.internalNotes) ?? null }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: {
        parent: { select: { id: true, name: true, kind: true } },
      },
    });
    // Only edits that can make it a duplicate: a new name or kind, or bringing it back
    const canDuplicate = dto.name !== undefined || dto.kind !== undefined || dto.isActive === true;
    return {
      ...updated,
      possibleDuplicates: canDuplicate
        ? await this.findSimilar(orgId, {
            name: dto.name ?? existing.name,
            kind: nextKind,
            excludeId: id,
          })
        : [],
    };
  }

  async deactivate(orgId: string, id: string) {
    const existing = await this.prisma.clientCompany.findFirst({
      where: { id, orgId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Client company not found.');
    }
    return this.prisma.clientCompany.update({
      where: { id },
      data: { isActive: false },
    });
  }
}

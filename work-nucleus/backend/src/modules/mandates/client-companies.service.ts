import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClientCompany, ClientCompanyKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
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
      include: {
        parent: { select: { id: true, name: true, kind: true } },
        _count: {
          select: {
            clientMandates: true,
            agencyMandates: true,
          },
        },
      },
      orderBy: [{ kind: 'asc' }, { name: 'asc' }],
    });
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

    return this.prisma.clientCompany.create({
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

    return this.prisma.clientCompany.update({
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

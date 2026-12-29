import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  canViewClientDetails,
  MANDATE_PUBLIC_EMPLOYER_SELECT,
  MandateEmployerLike,
  sanitizeMandateEmployer,
} from '../../common/organization-profile';

export interface SearchUserContext {
  id?: string;
  orgId?: string;
  userType?: string;
  role?: string;
}

const OFFER_ROLES = new Set(['ADMIN', 'HR', 'HIRING_MANAGER']);
const BGV_ROLES = new Set(['ADMIN', 'HR']);

/**
 * Matches the employer name candidates and scouts are shown on a mandate. A hidden role only
 * matches its public label: matching the client or the posting account would give it away.
 */
function shownEmployerMatches(query: string): Prisma.MandateWhereInput[] {
  const name = { contains: query, mode: 'insensitive' as const };
  const shownAsIs = { hideClientIdentity: false, displayCompanyName: null };
  return [
    { displayCompanyName: name },
    { ...shownAsIs, clientCompany: { name } },
    { ...shownAsIs, clientCompanyId: null, organization: { name } },
  ];
}

/** Search results carry only the employer's public name, never the fields used to work it out. */
function withPublicEmployerName<T extends MandateEmployerLike>(mandate: T) {
  const safe = sanitizeMandateEmployer(mandate);
  return {
    ...safe,
    organization: safe.organization ? { name: safe.organization.name } : null,
  };
}

function withNestedEmployerName<T extends { mandate?: MandateEmployerLike | null }>(row: T) {
  return { ...row, mandate: row.mandate ? withPublicEmployerName(row.mandate) : null };
}

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  private emptyResult(portal: 'company' | 'recruiter' | 'candidate' = 'company') {
    return {
      portal,
      candidates: [],
      hiringPlans: [],
      mandates: [],
      offers: [],
      assessments: [],
      bgvProfiles: [],
      jobs: [],
      referrals: [],
      applications: [],
    };
  }

  async searchForUser(user: SearchUserContext | undefined, rawQuery: string) {
    const query = (rawQuery || '').trim();
    if (!user || query.length < 2) {
      const portal =
        user?.userType === 'RECRUITER'
          ? 'recruiter'
          : user?.userType === 'CANDIDATE'
            ? 'candidate'
            : 'company';
      return this.emptyResult(portal);
    }

    if (user.userType === 'RECRUITER') {
      return this.searchRecruiter(user.id, query);
    }
    if (user.userType === 'CANDIDATE') {
      return this.searchCandidate(user.id, query);
    }
    if (
      user.userType === 'COMPANY_ADMIN' ||
      user.userType === 'COMPANY_USER' ||
      user.userType === 'PLATFORM_ADMIN'
    ) {
      return this.searchCompany(user, query);
    }

    return this.emptyResult('company');
  }

  // Backward-compatible tenant-scoped helper
  async search(orgId: string, query: string, role = 'ADMIN') {
    const trimmed = (query || '').trim();
    if (!orgId || trimmed.length < 2) {
      return this.emptyResult('company');
    }
    return this.searchCompany({ orgId, userType: 'COMPANY_ADMIN', role }, trimmed);
  }

  private async searchCompany(user: SearchUserContext, query: string) {
    // Defence-in-depth — Prisma ignores undefined in where, which would search across tenants.
    if (!user.orgId) {
      return this.emptyResult('company');
    }

    const orgId = user.orgId;
    const role = user.role || '';
    const canViewOffers = OFFER_ROLES.has(role);
    const canViewBgv = BGV_ROLES.has(role);
    const canSearchCodes = canViewClientDetails(role);

    const [candidates, mandates, hiringPlans, assessments, offers, bgvProfiles] =
      await Promise.all([
        this.prisma.candidate.findMany({
          where: {
            orgId,
            OR: [
              { name: { contains: query, mode: 'insensitive' } },
              { email: { contains: query, mode: 'insensitive' } },
              { currentRole: { contains: query, mode: 'insensitive' } },
              { currentCompany: { contains: query, mode: 'insensitive' } },
            ],
          },
          select: {
            id: true,
            name: true,
            email: true,
            currentRole: true,
            currentCompany: true,
          },
          take: 5,
        }),
        this.prisma.mandate.findMany({
          where: {
            orgId,
            OR: [
              { title: { contains: query, mode: 'insensitive' } },
              { department: { contains: query, mode: 'insensitive' } },
              { location: { contains: query, mode: 'insensitive' } },
              { hiringManagerName: { contains: query, mode: 'insensitive' } },
              { clientCompany: { name: { contains: query, mode: 'insensitive' } } },
              { partnerAgency: { name: { contains: query, mode: 'insensitive' } } },
              ...(canSearchCodes
                ? [
                    { internalRefCode: { contains: query, mode: 'insensitive' as const } },
                    {
                      clientCompany: {
                        internalCode: { contains: query, mode: 'insensitive' as const },
                      },
                    },
                    {
                      partnerAgency: {
                        internalCode: { contains: query, mode: 'insensitive' as const },
                      },
                    },
                  ]
                : []),
            ],
          },
          select: {
            id: true,
            title: true,
            department: true,
            location: true,
            status: true,
          },
          orderBy: { updatedAt: 'desc' },
          take: 5,
        }),
        this.prisma.hiringPlan.findMany({
          where: {
            orgId,
            OR: [
              { title: { contains: query, mode: 'insensitive' } },
              { department: { contains: query, mode: 'insensitive' } },
              { designation: { contains: query, mode: 'insensitive' } },
            ],
          },
          select: {
            id: true,
            title: true,
            department: true,
            status: true,
          },
          take: 5,
        }),
        this.prisma.hiringAssessment.findMany({
          where: {
            orgId,
            isActive: true,
            OR: [
              { title: { contains: query, mode: 'insensitive' } },
              { description: { contains: query, mode: 'insensitive' } },
            ],
          },
          select: {
            id: true,
            title: true,
            type: true,
            durationMinutes: true,
          },
          orderBy: { updatedAt: 'desc' },
          take: 5,
        }),
        canViewOffers
          ? this.prisma.offer.findMany({
              where: {
                orgId,
                application: {
                  OR: [
                    {
                      candidate: {
                        OR: [
                          { name: { contains: query, mode: 'insensitive' } },
                          { email: { contains: query, mode: 'insensitive' } },
                        ],
                      },
                    },
                    { mandate: { title: { contains: query, mode: 'insensitive' } } },
                    { hiringPlan: { title: { contains: query, mode: 'insensitive' } } },
                  ],
                },
              },
              select: {
                id: true,
                status: true,
                application: {
                  select: {
                    candidate: { select: { name: true, email: true } },
                    mandate: { select: { title: true } },
                    hiringPlan: { select: { title: true } },
                  },
                },
              },
              orderBy: { updatedAt: 'desc' },
              take: 5,
            })
          : Promise.resolve([]),
        canViewBgv
          ? this.prisma.bgvProfile.findMany({
              where: {
                orgId,
                OR: [
                  { vendorRefId: { contains: query, mode: 'insensitive' } },
                  {
                    candidate: {
                      OR: [
                        { name: { contains: query, mode: 'insensitive' } },
                        { email: { contains: query, mode: 'insensitive' } },
                      ],
                    },
                  },
                ],
              },
              select: {
                id: true,
                status: true,
                riskScore: true,
                candidate: { select: { name: true, email: true } },
              },
              orderBy: { updatedAt: 'desc' },
              take: 5,
            })
          : Promise.resolve([]),
      ]);

    return {
      ...this.emptyResult('company'),
      candidates,
      mandates,
      hiringPlans,
      assessments,
      offers,
      bgvProfiles,
    };
  }

  private async searchRecruiter(recruiterId: string | undefined, query: string) {
    if (!recruiterId) {
      return this.emptyResult('recruiter');
    }

    const now = new Date();
    const [mandates, referrals] = await Promise.all([
      this.prisma.mandate.findMany({
        where: {
          status: 'ACTIVE',
          AND: [
            {
              OR: [
                { applicationDeadline: null },
                { applicationDeadline: { gte: now } },
              ],
            },
            {
              OR: [
                { title: { contains: query, mode: 'insensitive' } },
                { department: { contains: query, mode: 'insensitive' } },
                { location: { contains: query, mode: 'insensitive' } },
                ...shownEmployerMatches(query),
              ],
            },
          ],
        },
        select: {
          id: true,
          title: true,
          department: true,
          location: true,
          status: true,
          ...MANDATE_PUBLIC_EMPLOYER_SELECT,
        },
        orderBy: { publishedAt: 'desc' },
        take: 5,
      }),
      this.prisma.referral.findMany({
        where: {
          recruiterId,
          OR: [
            {
              candidateProfile: {
                OR: [
                  { name: { contains: query, mode: 'insensitive' } },
                  { email: { contains: query, mode: 'insensitive' } },
                ],
              },
            },
            { mandate: { title: { contains: query, mode: 'insensitive' } } },
          ],
        },
        select: {
          id: true,
          status: true,
          mandate: {
            select: {
              id: true,
              title: true,
              ...MANDATE_PUBLIC_EMPLOYER_SELECT,
            },
          },
          candidateProfile: { select: { name: true, email: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 5,
      }),
    ]);

    return {
      ...this.emptyResult('recruiter'),
      mandates: mandates.map(withPublicEmployerName),
      referrals: referrals.map(withNestedEmployerName),
    };
  }

  private async searchCandidate(
    candidateProfileId: string | undefined,
    query: string,
  ) {
    if (!candidateProfileId) {
      return this.emptyResult('candidate');
    }

    const now = new Date();
    const [jobs, applications, referrals] = await Promise.all([
      this.prisma.mandate.findMany({
        where: {
          status: 'ACTIVE',
          acceptsDirectApply: true,
          AND: [
            {
              OR: [
                { applicationDeadline: null },
                { applicationDeadline: { gte: now } },
              ],
            },
            {
              OR: [
                { title: { contains: query, mode: 'insensitive' } },
                { department: { contains: query, mode: 'insensitive' } },
                { location: { contains: query, mode: 'insensitive' } },
                ...shownEmployerMatches(query),
              ],
            },
          ],
        },
        select: {
          id: true,
          title: true,
          department: true,
          location: true,
          workModel: true,
          ...MANDATE_PUBLIC_EMPLOYER_SELECT,
        },
        orderBy: { publishedAt: 'desc' },
        take: 5,
      }),
      this.prisma.candidateApplication.findMany({
        where: {
          candidateProfileId,
          OR: [
            { mandate: { title: { contains: query, mode: 'insensitive' } } },
            { mandate: { OR: shownEmployerMatches(query) } },
            { hiringPlan: { title: { contains: query, mode: 'insensitive' } } },
          ],
        },
        select: {
          id: true,
          status: true,
          mandate: {
            select: {
              id: true,
              title: true,
              ...MANDATE_PUBLIC_EMPLOYER_SELECT,
            },
          },
          hiringPlan: { select: { title: true } },
        },
        orderBy: { appliedAt: 'desc' },
        take: 5,
      }),
      this.prisma.referral.findMany({
        where: {
          candidateProfileId,
          OR: [
            { mandate: { title: { contains: query, mode: 'insensitive' } } },
            { mandate: { OR: shownEmployerMatches(query) } },
            { recruiter: { name: { contains: query, mode: 'insensitive' } } },
          ],
        },
        select: {
          id: true,
          status: true,
          mandate: {
            select: {
              id: true,
              title: true,
              ...MANDATE_PUBLIC_EMPLOYER_SELECT,
            },
          },
          recruiter: { select: { name: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 5,
      }),
    ]);

    return {
      ...this.emptyResult('candidate'),
      jobs: jobs.map(withPublicEmployerName),
      applications: applications.map(withNestedEmployerName),
      referrals: referrals.map(withNestedEmployerName),
    };
  }
}

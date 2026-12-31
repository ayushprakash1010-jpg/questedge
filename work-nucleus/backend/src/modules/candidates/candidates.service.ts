import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CONSENTED_REFERRAL_WHERE,
  maskReferralForCompany,
} from '../../common/candidate-consent';
import { CreateCandidateDto } from './dto/create-candidate.dto';
import { UpdateCandidateDto } from './dto/update-candidate.dto';
import { QueryCandidatesDto } from './dto/query-candidates.dto';
import { Prisma } from '@prisma/client';
import { isSafePublicUrlAsync } from '../external-jobs/services/url-safety.util';
import {
  extractApplicationAttribution,
  mergeNotesPreservingAttribution,
} from '../../common/candidate-profile.util';

/** The best AI score a candidate has, on one role when the list is for one role. */
function bestAiScore(candidate: { applications?: any[] }, roleId?: string): number | null {
  const scores = (candidate.applications ?? [])
    .filter((app) => !roleId || app.mandateId === roleId || app.hiringPlanId === roleId)
    .filter((app) => app.aiMatchScore !== null && app.aiMatchScore !== undefined)
    .map((app) => Number(app.aiMatchScore));
  return scores.length > 0 ? Math.max(...scores) : null;
}

/** Sorts in place. Candidates nobody has scored stay at the end either way. */
function sortByBestScore(candidates: any[], order: 'asc' | 'desc', roleId?: string): void {
  const scores = new Map(candidates.map((c) => [c, bestAiScore(c, roleId)]));
  candidates.sort((a, b) => {
    const [left, right] = [scores.get(a) ?? null, scores.get(b) ?? null];
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    return order === 'asc' ? left - right : right - left;
  });
}

@Injectable()
export class CandidatesService {
  constructor(private readonly prisma: PrismaService) {}

  private async validateResumeUrl(
    orgId: string,
    resumeUrl?: string,
    existingResumeUrl?: string | null,
  ): Promise<void> {
    if (!resumeUrl) return;
    const trimmed = resumeUrl.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const safe = await isSafePublicUrlAsync(trimmed);
      if (!safe) {
        throw new BadRequestException('Invalid or unsafe resume URL');
      }
      return;
    }
    if (existingResumeUrl && trimmed === existingResumeUrl) {
      return;
    }
    if (!trimmed.startsWith(`resumes/${orgId}/`) || trimmed.includes('..')) {
      throw new BadRequestException(
        'Resume storage key must be an HTTPS URL or belong to your organization',
      );
    }
  }

  async create(orgId: string, dto: CreateCandidateDto) {
    await this.validateResumeUrl(orgId, dto.resumeUrl);
    const existing = await this.prisma.candidate.findUnique({
      where: { orgId_email: { orgId, email: dto.email } },
    });
    if (existing) {
      throw new ConflictException(
        'A candidate with this email already exists in your organization',
      );
    }

    return this.prisma.candidate.create({
      data: {
        ...dto,
        orgId,
        experienceYears: dto.experienceYears
          ? new Prisma.Decimal(dto.experienceYears)
          : null,
        expectedCtc: dto.expectedCtc
          ? new Prisma.Decimal(dto.expectedCtc)
          : null,
      },
    });
  }

  async findAll(orgId: string, query: QueryCandidatesDto) {
    if (!orgId) {
      return { data: [], meta: { total: 0, page: 1, limit: query.limit || 20, totalPages: 0 } };
    }

    const {
      page = 1,
      limit = 20,
      q,
      source,
      hiringPlanId,
      mandateId,
      status,
      topN,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = query;

    const planOrMandateId = mandateId || hiringPlanId;

    const appStatusFilter =
      status === 'PENDING_REVIEW'
        ? 'ACTIVE'
        : status && ['ACTIVE', 'SELECTED', 'REJECTED', 'ON_HOLD', 'WITHDRAWN'].includes(status)
          ? status
          : undefined;

    const where: Prisma.CandidateWhereInput = { orgId };
    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
      ];
    }
    if (source) where.source = source;
    if (planOrMandateId || appStatusFilter) {
      where.applications = {
        some: {
          ...(planOrMandateId
            ? {
                OR: [
                  { hiringPlanId: planOrMandateId },
                  { mandateId: planOrMandateId },
                ],
              }
            : {}),
          ...(appStatusFilter ? { status: appStatusFilter as any } : {}),
        },
      };
    }

    // For topN by AI score, we need a special query
    if (topN && planOrMandateId) {
      return this.findTopByAiScore(orgId, planOrMandateId, topN, where);
    }

    // The top N are always the best scores, whatever the list was sorted by
    const sortByScore = Boolean(topN) || sortBy === 'aiMatchScore';
    // Scores come from applications and referrals together, so that sort waits for the full list
    let orderBy: Prisma.CandidateOrderByWithRelationInput;
    if (sortByScore) {
      orderBy = { createdAt: 'desc' };
    } else if (sortBy === 'name') {
      orderBy = { name: sortOrder };
    } else {
      orderBy = { createdAt: sortOrder };
    }

    const effectiveLimit = topN || limit;
    const skip = topN ? 0 : (page - 1) * effectiveLimit;

    const [rawPlanCandidates, planTotal] = await Promise.all([
      this.prisma.candidate.findMany({
        where,
        orderBy,
        include: {
          applications: {
            select: {
              id: true,
              hiringPlanId: true,
              mandateId: true,
              referralId: true,
              candidateProfileId: true,
              sourceType: true,
              status: true,
              aiMatchScore: true,
              aiMatchSummary: true,
              appliedAt: true,
              hiringPlan: { select: { id: true, title: true } },
              mandate: { select: { id: true, title: true } },
              offer: { select: { id: true, status: true } },
              candidateProfile: {
                select: {
                  id: true,
                  resumeUrl: true,
                  headline: true,
                  skills: true,
                  currentCompany: true,
                  currentDesignation: true,
                  experienceYears: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.candidate.count({ where }),
    ]);

    // Backfill candidateProfileId, resumeUrl, and per-mandate channel attribution (without exposing raw notes in list payloads)
    const planCandidates = rawPlanCandidates.map((c: any) => {
      const enrichedApps = (c.applications || []).map((a: any) => {
        const attrScopeId = a.mandateId || (a.hiringPlanId ? `hp_${a.hiringPlanId}` : null);
        const appAttr = extractApplicationAttribution(c.notes, attrScopeId);
        return {
          ...a,
          isReferral: Boolean(a.referralId),
          referralId: a.referralId ?? null,
          mandateId: a.mandateId ?? null,
          isApplicationRecord: true,
          channelSource: appAttr.utmSource,
          channelLabel: appAttr.channelLabel,
          linkedinUrl: appAttr.linkedinUrl,
        };
      });

      const appWithProfile =
        enrichedApps.find(
          (a: any) =>
            a.candidateProfile &&
            (!planOrMandateId ||
              a.mandateId === planOrMandateId ||
              a.hiringPlanId === planOrMandateId),
        ) || enrichedApps.find((a: any) => a.candidateProfile);

      const primaryApp =
        enrichedApps.find(
          (a: any) =>
            planOrMandateId &&
            (a.mandateId === planOrMandateId || a.hiringPlanId === planOrMandateId),
        ) || enrichedApps[0];
      const fallbackAttr = extractApplicationAttribution(c.notes);
      const linkedProfile = appWithProfile?.candidateProfile;
      const { notes: _omitNotes, ...safeCandidate } = c;
      return {
        ...safeCandidate,
        channelSource: primaryApp?.channelSource ?? fallbackAttr.utmSource,
        channelLabel: primaryApp?.channelLabel ?? fallbackAttr.channelLabel,
        linkedinUrl: primaryApp?.linkedinUrl ?? fallbackAttr.linkedinUrl,
        applications: enrichedApps,
        candidateProfileId:
          c.candidateProfileId || appWithProfile?.candidateProfileId || linkedProfile?.id,
        resumeUrl: c.resumeUrl || linkedProfile?.resumeUrl || null,
        ...(linkedProfile ? { candidateProfile: linkedProfile } : {}),
      };
    });

    // Query mandate referrals if source is all or REFERRAL
    let referralCandidates: any[] = [];
    if (!source || source === 'REFERRAL') {
      const referralWhere: any = { mandate: { orgId } };
      if (planOrMandateId) {
        referralWhere.mandateId = planOrMandateId;
      }
      if (status) {
        if (status === 'PENDING_REVIEW') {
          referralWhere.status = {
            in: ['UNDER_REVIEW', 'SHORTLISTED', 'CANDIDATE_ACCEPTED', 'ACTIVATED', 'PENDING_CONSENT', 'CONSENT_REQUESTED'],
          };
        } else if (status === 'SELECTED') {
          referralWhere.status = { in: ['SELECTED', 'HIRED'] };
        } else if (status === 'REJECTED') {
          referralWhere.status = { in: ['REJECTED', 'CANDIDATE_DECLINED'] };
        } else if (status === 'WITHDRAWN') {
          referralWhere.status = 'WITHDRAWN';
        } else if (status === 'ACTIVE') {
          referralWhere.status = {
            in: ['PENDING_CONSENT', 'CONSENT_REQUESTED', 'CANDIDATE_ACCEPTED', 'ACTIVATED', 'UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW'],
          };
        } else if (status === 'ON_HOLD') {
          referralWhere.id = '00000000-0000-0000-0000-000000000000';
        }
      }
      if (q) {
        referralWhere.candidateProfile = {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
          ],
        };
        // Otherwise a search would confirm the name behind a hidden referral
        referralWhere.AND = [CONSENTED_REFERRAL_WHERE];
      }

      const referrals = await this.prisma.referral.findMany({
        where: referralWhere,
        include: {
          candidateProfile: true,
          consent: { select: { status: true } },
          mandate: { select: { id: true, title: true } },
        },
        orderBy: { createdAt: sortOrder },
      });

      referralCandidates = referrals
        .filter((r) => r.candidateProfile && r.candidateProfile.email)
        .map(maskReferralForCompany)
        .map((r) => ({
          // A hidden candidate is listed by referral, so nothing links them to other records
          id: r.candidateProfile.id ?? r.id,
          orgId,
          isCandidateHidden: r.isCandidateHidden,
          consentStatus: r.consent?.status ?? null,
          name: r.isCandidateHidden ? null : r.candidateProfile.name || 'Candidate',
          email: r.candidateProfile.email,
          phone: r.candidateProfile.phone,
          resumeUrl: r.candidateProfile.resumeUrl,
          headline: r.candidateProfile.headline,
          source: 'REFERRAL',
          currentCompany: r.isCandidateHidden ? null : r.candidateProfile.currentCompany,
          currentRole: r.candidateProfile.currentDesignation,
          experienceYears: r.candidateProfile.experienceYears
            ? new Prisma.Decimal(r.candidateProfile.experienceYears)
            : null,
          expectedCtc: null,
          noticePeriodDays: null,
          notes: r.recruiterNote,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          applications: [
            {
              id: r.id,
              hiringPlanId: r.mandateId,
              referralId: r.id,
              mandateId: r.mandateId,
              isReferral: true,
              isApplicationRecord: false,
              status:
                r.status === 'HIRED' || r.status === 'SELECTED'
                  ? 'SELECTED'
                  : r.status === 'REJECTED' ||
                      r.status === 'CANDIDATE_DECLINED'
                    ? 'REJECTED'
                    : r.status === 'WITHDRAWN'
                      ? 'WITHDRAWN'
                      : 'ACTIVE',
              aiMatchScore: r.aiMatchScore
                ? new Prisma.Decimal(r.aiMatchScore.toString())
                : null,
              aiMatchSummary: r.aiMatchSummary || (r as any).aiSummary || null,
              appliedAt: r.createdAt,
              hiringPlan: { id: r.mandate?.id || r.mandateId, title: r.mandate?.title || 'Job Mandate' },
            },
          ],
        }));
    }

    // Combine and deduplicate by email
    const candidateMap = new Map<string, any>();
    for (const c of planCandidates) {
      if (c && c.email) {
        candidateMap.set(c.email.toLowerCase(), c);
      }
    }
    for (const rc of referralCandidates) {
      if (rc?.isCandidateHidden) {
        candidateMap.set(`referral:${rc.id}`, rc);
      } else if (rc && rc.email) {
        const key = rc.email.toLowerCase();
        if (candidateMap.has(key)) {
          const existing = candidateMap.get(key);
          const existingApps = existing.applications || [];
          const newReferralApps = (rc.applications || []).filter(
            (rcApp: any) =>
              !existingApps.some(
                (ea: any) => ea.referralId === rcApp.id || ea.id === rcApp.id,
              ),
          );
          existing.applications = [...existingApps, ...newReferralApps];
          // If the candidate has referrals, prioritize REFERRAL status
          if (rc.source === 'REFERRAL') {
            existing.source = 'REFERRAL';
          }
          if (!existing.resumeUrl && rc.resumeUrl) {
            existing.resumeUrl = rc.resumeUrl;
          }
          if (!existing.candidateProfileId && rc.id) {
            existing.candidateProfileId = rc.id;
          }
        } else {
          candidateMap.set(key, rc);
        }
      }
    }

    const combined = Array.from(candidateMap.values());
    if (sortByScore) {
      sortByBestScore(combined, topN ? 'desc' : sortOrder, planOrMandateId);
    }
    const total = combined.length;
    const paginated = combined.slice(skip, skip + effectiveLimit);

    return {
      data: paginated,
      meta: {
        total,
        page: topN ? 1 : page,
        limit: effectiveLimit,
        totalPages: Math.ceil(total / effectiveLimit),
      },
    };
  }

  /**
   * Get top N candidates for a specific hiring plan, sorted by AI match score desc.
   */
  private async findTopByAiScore(
    orgId: string,
    hiringPlanId: string,
    topN: number,
    baseWhere: Prisma.CandidateWhereInput,
  ) {
    // Query applications directly, then map back to candidates
    const topApps = await this.prisma.candidateApplication.findMany({
      where: {
        OR: [{ hiringPlanId }, { mandateId: hiringPlanId }],
        aiMatchScore: { not: null },
        candidate: baseWhere,
      },
      orderBy: { aiMatchScore: 'desc' },
      take: topN,
      include: {
        candidate: true,
        hiringPlan: { select: { id: true, title: true } },
        mandate: { select: { id: true, title: true } },
      },
    });

    const data = topApps.map((app) => {
      const attrScopeId = app.mandateId || (app.hiringPlanId ? `hp_${app.hiringPlanId}` : null);
      const attr = extractApplicationAttribution(app.candidate.notes, attrScopeId);
      const { notes: _omitNotes, ...safeCandidate } = app.candidate;
      return {
        ...safeCandidate,
        channelSource: attr.utmSource,
        channelLabel: attr.channelLabel,
        linkedinUrl: attr.linkedinUrl,
        applications: [
          {
            id: app.id,
            hiringPlanId: app.hiringPlanId,
            mandateId: app.mandateId,
            status: app.status,
            aiMatchScore: app.aiMatchScore,
            aiMatchSummary: app.aiMatchSummary,
            appliedAt: app.appliedAt,
            hiringPlan: app.hiringPlan,
            mandate: app.mandate,
            channelSource: attr.utmSource,
            channelLabel: attr.channelLabel,
            linkedinUrl: attr.linkedinUrl,
          },
        ],
      };
    });

    return {
      data,
      meta: { total: data.length, page: 1, limit: topN, totalPages: 1 },
    };
  }

  async findOne(orgId: string, id: string) {
    const candidate = await this.prisma.candidate.findFirst({
      where: { id, orgId },
      include: {
        applications: {
          include: {
            hiringPlan: { select: { id: true, title: true, department: true } },
            currentStage: { select: { id: true, name: true, stageType: true } },
            stageHistory: {
              include: { stage: { select: { name: true, stageType: true } } },
              orderBy: { enteredAt: 'asc' },
            },
          },
        },
      },
    });
    if (!candidate) throw new NotFoundException('Candidate not found');
    return candidate;
  }

  async update(orgId: string, id: string, dto: UpdateCandidateDto) {
    const existing = await this.findOne(orgId, id);
    await this.validateResumeUrl(orgId, dto.resumeUrl, existing.resumeUrl);
    const nextNotes =
      dto.notes !== undefined
        ? mergeNotesPreservingAttribution(existing.notes, dto.notes)
        : undefined;
    return this.prisma.candidate.update({
      where: { id },
      data: {
        ...dto,
        ...(nextNotes !== undefined ? { notes: nextNotes } : {}),
        ...(dto.experienceYears !== undefined && {
          experienceYears: dto.experienceYears
            ? new Prisma.Decimal(dto.experienceYears)
            : null,
        }),
        ...(dto.expectedCtc !== undefined && {
          expectedCtc: dto.expectedCtc
            ? new Prisma.Decimal(dto.expectedCtc)
            : null,
        }),
      },
    });
  }
}

import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { isPlaceholderEmail } from '../../common/account-email';
import { HotCacheService } from '../cache/cache.service';
import { AggregationService } from './services/aggregation.service';
import {
  MATCH_ALGORITHM_VERSION_AT,
  MatchPrecomputeService,
} from './services/match-precompute.service';
import {
  OPEN_TO_INDIA_FILTER,
  canonicalizeCityNames,
  jobsWithinReach,
} from './services/job-location.util';
import {
  SearchTerm,
  hasSkill,
  matchesWholeWords,
  readSearch,
  searchTermClauses,
  textHasTerm,
} from './services/job-search.util';
import { getLinkToCheck } from './connectors/himalayas.connector';
import { SearchExternalJobsDto } from './dto/search-external-jobs.dto';
import { Prisma } from '@prisma/client';

/** Everything a job card shows. All tabs share this list, so a job looks the same on each. */
const JOB_CARD_FIELDS = {
  id: true,
  sourceName: true,
  sourceId: true,
  title: true,
  companyName: true,
  companyLogoUrl: true,
  location: true,
  city: true,
  state: true,
  country: true,
  isRemote: true,
  workplaceType: true,
  salaryMin: true,
  salaryMax: true,
  salaryCurrency: true,
  salaryPeriod: true,
  salaryRaw: true,
  descriptionSnippet: true,
  employmentType: true,
  department: true,
  extractedSkills: true,
  tags: true,
  experienceLevel: true,
  requiredExperience: true,
  applyUrl: true,
  postedAt: true,
  createdAt: true,
} satisfies Prisma.ExternalJobSelect;

/** Safety limit for one search. The whole market is about 6,000 jobs today. */
const MAX_SEARCH_ROWS = 20_000;

/** Filter values sent by the page -> what we store. Pages opened before this change still work. */
const STORED_FILTER_VALUES: Record<string, string> = {
  onsite: 'OnSite',
  intern: 'Intern',
  entry: 'Fresher',
  junior: 'Fresher',
  mid: 'Mid',
  senior: 'Senior',
  lead: 'Lead',
};
const toStoredValue = (value: string) =>
  STORED_FILTER_VALUES[value.toLowerCase()] ?? value;

/** Rough dollar value of one unit of each currency. Only used to put salaries in order. */
const APPROX_USD: Record<string, number> = {
  USD: 1, EUR: 1.15, GBP: 1.3, CHF: 1.2, CAD: 0.72, AUD: 0.65, NZD: 0.6, SGD: 0.77,
  AED: 0.27, SAR: 0.27, ILS: 0.28, PLN: 0.27, RON: 0.22, BRL: 0.18, DKK: 0.15, SEK: 0.1,
  NOK: 0.1, MXN: 0.055, PHP: 0.017, INR: 0.0115, JPY: 0.0065, KRW: 0.0007,
};
const PAYMENTS_PER_YEAR: Record<string, number> = { MONTH: 12, WEEK: 52, DAY: 260, HOUR: 2080 };

/** Yearly pay in rough dollars, so ₹80 lakh does not rank above $300,000. -1 when unknown. */
function comparableYearlyPay(job: {
  salaryMin?: unknown;
  salaryMax?: unknown;
  salaryCurrency?: string | null;
  salaryPeriod?: string | null;
}): number {
  const amount = Number(job.salaryMax ?? job.salaryMin ?? 0);
  if (!amount) return -1;
  const perYear = PAYMENTS_PER_YEAR[job.salaryPeriod || ''] ?? 1;
  return amount * perYear * (APPROX_USD[job.salaryCurrency || ''] ?? 0);
}

@Injectable()
export class ExternalJobsService {
  private readonly logger = new Logger(ExternalJobsService.name);
  private manualSyncStatus: {
    status: 'idle' | 'running' | 'completed' | 'failed';
    startedAt: string | null;
    completedAt: string | null;
    message: string;
  } = {
    status: 'idle',
    startedAt: null,
    completedAt: null,
    message: 'No manual sync has run yet.',
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: HotCacheService,
    private readonly aggregation: AggregationService,
    private readonly matchPrecompute: MatchPrecomputeService,
  ) {}

  private normalizeJobTitleForDedup(title?: string | null): string {
    return (title || '')
      .toLowerCase()
      .trim()
      .replace(
        /\s*(?:\(|\[|,|-|–|—)\s*(?:noram|us\/canada|north america|u\.s\.|usa|us|uk|emea|apac|latam|india|europe|germany|canada|global|remote|hybrid|sf|nyc|ny|la|boston|seattle|austin|london|berlin|toronto|bengaluru|bangalore)\s*[\)\]]*\s*$/i,
        '',
      )
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** The same key means the same job, posted for several places. Empty when there is nothing to compare. */
  private duplicateKey(
    job: { companyName?: string | null; title?: string | null } | null | undefined,
  ): string {
    const company = (job?.companyName || '').toLowerCase().trim();
    const title = this.normalizeJobTitleForDedup(job?.title);
    return company || title ? `${company}|${title}` : '';
  }

  private dedupeJobsByCompanyAndTitle<T>(
    items: T[],
    getJob: (item: T) => { companyName?: string | null; title?: string | null } | null | undefined,
  ): T[] {
    const seenKeys = new Set<string>();
    return items.filter((item) => {
      const key = this.duplicateKey(getJob(item));
      if (!key) return true;
      if (seenKeys.has(key)) return false;
      seenKeys.add(key);
      return true;
    });
  }

  /** Drops a job abroad when the same job is also open to people in India. */
  private preferPostingsForIndia<
    T extends {
      companyName?: string | null;
      title?: string | null;
      country?: string | null;
      city?: string | null;
      location?: string | null;
    },
  >(jobs: T[]): T[] {
    const openToIndia = new Set(jobsWithinReach(jobs, []));
    const keys = new Set([...openToIndia].map((job) => this.duplicateKey(job)).filter(Boolean));
    return jobs.filter((job) => openToIndia.has(job) || !keys.has(this.duplicateKey(job)));
  }

  private readonly inFlightRecomputes = new Map<string, Promise<boolean>>();

  private ensureFreshCandidateMatches(
    candidateProfileId: string,
    preloadedMatches?: Array<{ computedAt?: Date | string | null }>,
  ): Promise<boolean> {
    const existingFlight = this.inFlightRecomputes.get(candidateProfileId);
    if (existingFlight) {
      return existingFlight;
    }

    const promise = (async () => {
      const [existingSample, candidate] = await Promise.all([
        preloadedMatches !== undefined
          ? Promise.resolve(preloadedMatches)
          : this.prisma.externalJobMatch.findMany({
              where: { candidateProfileId },
              orderBy: { computedAt: 'desc' },
              take: 1,
              select: { computedAt: true },
            }),
        this.prisma.candidateProfile.findUnique({
          where: { id: candidateProfileId },
        }),
      ]);

      const latestComputedAt = existingSample[0]?.computedAt
        ? new Date(existingSample[0].computedAt)
        : null;
      const isStaleVersion = Boolean(
        latestComputedAt && latestComputedAt < MATCH_ALGORITHM_VERSION_AT,
      );
      const isStaleForProfile = Boolean(
        latestComputedAt &&
          candidate?.updatedAt &&
          latestComputedAt < new Date(candidate.updatedAt),
      );

      if (
        candidate &&
        typeof this.matchPrecompute?.computeMatchesForCandidate === 'function' &&
        (existingSample.length === 0 || isStaleVersion || isStaleForProfile)
      ) {
        await this.matchPrecompute.computeMatchesForCandidate(candidate);
        return true;
      }
      return false;
    })().finally(() => {
      this.inFlightRecomputes.delete(candidateProfileId);
    });

    this.inFlightRecomputes.set(candidateProfileId, promise);
    return promise;
  }

  private computeSearchRelevanceRank(
    job: any,
    searchQuery: string,
    terms: SearchTerm[],
    matchScore: number | null,
    prioritizeMatchScore: boolean,
  ): number {
    if (prioritizeMatchScore && terms.length === 0) {
      return matchScore ?? 0;
    }

    const q = searchQuery.trim().toLowerCase();
    let relevance = 0;
    if (terms.length === 1 ? textHasTerm(job.title, terms[0]) : q && (job.title || '').toLowerCase().includes(q)) {
      relevance += 45;
    }
    for (const term of terms) {
      if (textHasTerm(job.title, term)) relevance += 18;
      if (hasSkill(job, term)) relevance += 14;
      if (textHasTerm(job.department, term)) relevance += 8;
    }

    const scoreWeight = prioritizeMatchScore ? 1.0 : 0.45;
    return relevance + (matchScore ?? 0) * scoreWeight;
  }

  async searchJobs(dto: SearchExternalJobsDto, candidateProfileId?: string) {
    const { limit = 20, page = 1 } = dto;
    const skip = (page - 1) * limit;
    const worldwide = dto.scope === 'worldwide';

    const where: Prisma.ExternalJobWhereInput = {
      isActive: true,
      ...(!worldwide && OPEN_TO_INDIA_FILTER),
    };
    const andClauses: Prisma.ExternalJobWhereInput[] = [];

    const searchTerms = readSearch(dto.search);
    if (searchTerms.length === 1) {
      where.OR = searchTermClauses(searchTerms[0]);
    } else {
      for (const term of searchTerms) {
        andClauses.push({ OR: searchTermClauses(term) });
      }
    }

    if (dto.location) {
      const place = canonicalizeCityNames(dto.location);
      const locFilter = [
        { city: { contains: place, mode: 'insensitive' as const } },
        { state: { contains: place, mode: 'insensitive' as const } },
        { location: { contains: place, mode: 'insensitive' as const } },
      ];
      if (where.OR) {
        andClauses.push({ OR: where.OR }, { OR: locFilter });
        delete where.OR;
      } else if (andClauses.length > 0) {
        andClauses.push({ OR: locFilter });
      } else {
        where.OR = locFilter;
      }
    }

    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    if (dto.workplaceType) where.workplaceType = toStoredValue(dto.workplaceType);
    if (dto.experienceLevel) where.experienceLevel = toStoredValue(dto.experienceLevel);
    if (dto.employmentType) where.employmentType = dto.employmentType;
    if (dto.sourceName) where.sourceName = dto.sourceName;
    if (dto.salaryMin) where.salaryMax = { gte: dto.salaryMin };
    if (dto.salaryMax) where.salaryMin = { lte: dto.salaryMax };

    if (dto.postedWithin) {
      const now = new Date();
      const cutoff = new Date();
      switch (dto.postedWithin) {
        case '24h': cutoff.setHours(now.getHours() - 24); break;
        case '3d': cutoff.setDate(now.getDate() - 3); break;
        case '7d': cutoff.setDate(now.getDate() - 7); break;
        case '14d': cutoff.setDate(now.getDate() - 14); break;
        case '30d': cutoff.setDate(now.getDate() - 30); break;
      }
      where.postedAt = { gte: cutoff };
    }

    const useMatchRanking =
      dto.sortBy === 'match' || dto.sortBy === 'relevance';
    const sortBySalary = dto.sortBy === 'salary';
    const needsWholeWords = searchTerms.some((term) => term.wholeWord);
    // Postgres puts empty values first when sorting downwards, unless told otherwise.
    const newestFirst = { postedAt: { sort: 'desc', nulls: 'last' } } as const;

    if (candidateProfileId && useMatchRanking) {
      await this.ensureFreshCandidateMatches(candidateProfileId);
    }

    // Load only what sorting and duplicate removal need, for every match. Working on the
    // full list is what keeps the total right and every page full.
    const [found, matches] = await Promise.all([
      this.prisma.externalJob.findMany({
        where,
        orderBy: sortBySalary
          ? [{ salaryMax: { sort: 'desc', nulls: 'last' } }, newestFirst]
          : newestFirst,
        take: MAX_SEARCH_ROWS,
        select: {
          id: true,
          title: true,
          companyName: true,
          ...((useMatchRanking || needsWholeWords) && { department: true, extractedSkills: true }),
          ...((worldwide || needsWholeWords) && { country: true, city: true, location: true }),
          ...(sortBySalary && {
            salaryMin: true,
            salaryMax: true,
            salaryCurrency: true,
            salaryPeriod: true,
          }),
        },
      }),
      // At most 100 rows are stored per candidate.
      candidateProfileId
        ? this.prisma.externalJobMatch.findMany({
            where: { candidateProfileId },
            select: { externalJobId: true, totalScore: true, matchedSkills: true },
          })
        : [],
    ]);
    const matchByJobId = new Map(matches.map((m) => [m.externalJobId, m]));

    let ordered = needsWholeWords
      ? found.filter((job) => matchesWholeWords(job, searchTerms))
      : found;
    if (worldwide) ordered = this.preferPostingsForIndia(ordered);
    if (useMatchRanking || sortBySalary) {
      const rankOf = (job: (typeof found)[number]) =>
        sortBySalary
          ? comparableYearlyPay(job)
          : this.computeSearchRelevanceRank(
              job,
              dto.search || '',
              searchTerms,
              matchByJobId.get(job.id)?.totalScore ?? null,
              dto.sortBy === 'match',
            );
      // Sorting keeps the database order for equal ranks, so ties stay newest first.
      ordered = ordered
        .map((job) => ({ job, rank: rankOf(job) }))
        .sort((a, b) => b.rank - a.rank)
        .map(({ job }) => job);
    }

    const unique = this.dedupeJobsByCompanyAndTitle(ordered, (j) => j);
    const pageJobs = unique.slice(skip, skip + limit);
    const details = await this.prisma.externalJob.findMany({
      where: { id: { in: pageJobs.map((j) => j.id) } },
      select: JOB_CARD_FIELDS,
    });
    const detailsById = new Map(details.map((j) => [j.id, j]));

    let jobs: any[] = pageJobs.map((job) => ({ ...job, ...detailsById.get(job.id) }));
    if (candidateProfileId) {
      jobs = await this.markSavedJobs(
        candidateProfileId,
        jobs.map((job) => ({
          ...job,
          matchScore: matchByJobId.get(job.id)?.totalScore ?? null,
          matchedSkills: matchByJobId.get(job.id)?.matchedSkills ?? null,
        })),
      );
    }

    return {
      jobs,
      pagination: {
        page,
        limit,
        total: unique.length,
        totalPages: Math.ceil(unique.length / limit),
        hasNext: skip + limit < unique.length,
      },
    };
  }

  /** Adds `isSaved: true` to the jobs this person has bookmarked. */
  private async markSavedJobs<T extends { id: string }>(
    candidateProfileId: string,
    jobs: T[],
  ): Promise<Array<T & { isSaved?: boolean }>> {
    const saves = await this.prisma.externalSavedJob.findMany({
      where: { candidateProfileId, externalJobId: { in: jobs.map((j) => j.id) } },
      select: { externalJobId: true },
    });
    const savedIds = new Set(saves.map((s) => s.externalJobId));
    return jobs.map((job) => (savedIds.has(job.id) ? { ...job, isSaved: true } : job));
  }

  async getJobById(id: string, candidateProfileId?: string) {
    const job = await this.prisma.externalJob.findUnique({ where: { id } });

    if (!job || !job.isActive) {
      throw new NotFoundException('Job not found or no longer active');
    }

    let matchData = null;
    let isSaved = false;

    if (candidateProfileId) {
      [matchData, isSaved] = await Promise.all([
        this.prisma.externalJobMatch
          .findUnique({
            where: {
              candidateProfileId_externalJobId: {
                candidateProfileId,
                externalJobId: id,
              },
            },
          })
          .then((m) => m || null),
        this.prisma.externalSavedJob
          .findUnique({
            where: {
              candidateProfileId_externalJobId: {
                candidateProfileId,
                externalJobId: id,
              },
            },
          })
          .then((s) => !!s),
      ]);
    }

    return { ...job, matchData, isSaved };
  }

  private async assertCandidateProfileExists(candidateProfileId: string): Promise<boolean> {
    if (!candidateProfileId) return false;
    if (!this.prisma?.candidateProfile) return true;
    const directCheck = await this.prisma.candidateProfile.findUnique({
      where: { id: candidateProfileId },
      select: { id: true },
    });
    return Boolean(directCheck);
  }

  async toggleSave(candidateProfileId: string, externalJobId: string) {
    if (!(await this.assertCandidateProfileExists(candidateProfileId))) {
      throw new BadRequestException(
        'Complete your resume profile under Profile to save external jobs.',
      );
    }

    const job = await this.prisma.externalJob.findUnique({
      where: { id: externalJobId },
      select: { id: true },
    });
    if (!job) {
      throw new NotFoundException('Job not found');
    }

    const existing = await this.prisma.externalSavedJob.findUnique({
      where: {
        candidateProfileId_externalJobId: {
          candidateProfileId,
          externalJobId,
        },
      },
    });

    if (existing) {
      await this.prisma.externalSavedJob.delete({
        where: { id: existing.id },
      });
      return { saved: false };
    }

    await this.prisma.externalSavedJob.create({
      data: { candidateProfileId, externalJobId },
    });
    return { saved: true };
  }

  async recordClick(candidateProfileId: string, externalJobId: string) {
    const job = await this.prisma.externalJob.findUnique({
      where: { id: externalJobId },
      select: { applyUrl: true },
    });

    if (!job) throw new NotFoundException('Job not found');

    if (!(await this.assertCandidateProfileExists(candidateProfileId))) {
      throw new NotFoundException('Candidate profile not found');
    }

    await this.prisma.externalJobClick.create({
      data: { candidateProfileId, externalJobId },
    });

    return { applyUrl: job.applyUrl };
  }

  async reportApplied(candidateProfileId: string, externalJobId: string) {
    if (!(await this.assertCandidateProfileExists(candidateProfileId))) {
      throw new NotFoundException('Candidate profile not found');
    }

    const click = await this.prisma.externalJobClick.findFirst({
      where: { candidateProfileId, externalJobId },
      orderBy: { clickedAt: 'desc' },
    });

    if (click) {
      await this.prisma.externalJobClick.update({
        where: { id: click.id },
        data: { selfReportedApplied: true, appliedAt: new Date() },
      });
    } else {
      await this.prisma.externalJobClick.create({
        data: {
          candidateProfileId,
          externalJobId,
          selfReportedApplied: true,
          appliedAt: new Date(),
        },
      });
    }

    return { reported: true };
  }

  async reportInactive(externalJobId: string, candidateProfileId?: string) {
    const job = await this.prisma.externalJob.findUnique({
      where: { id: externalJobId },
      select: { id: true, applyUrl: true, isActive: true, companyName: true },
    });

    if (!job) {
      throw new NotFoundException('External job not found');
    }

    if (!job.isActive) {
      return {
        reported: true,
        deactivated: true,
        message: 'Thank you. This listing is already closed.',
      };
    }

    // Trigger an immediate URL verification probe on this job with SSRF protection
    let confirmedDead = false;
    try {
      const axios = require('axios');
      const { buildSsrfSafeAxiosConfig } = await import('./services/url-safety.util');
      const link = getLinkToCheck(job.applyUrl);
      const ssrfConfig = await buildSsrfSafeAxiosConfig(link, 5);
      const response = await axios.get(link, {
        ...ssrfConfig,
        timeout: 5000,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        validateStatus: () => true,
        responseType: 'stream',
      });
      // Only the status matters, so the page itself is never downloaded.
      response.data?.destroy?.();

      if (response.status === 404 || response.status === 410) {
        confirmedDead = true;
        await this.prisma.externalJob.update({
          where: { id: job.id },
          data: { isActive: false, lastVerifiedAt: new Date() },
        });
        this.logger.log(
          `[Candidate Report] Deactivated job ${job.id} (${job.companyName}) — returned HTTP ${response.status}`,
        );
      } else {
        await this.prisma.externalJob.update({
          where: { id: job.id },
          data: { lastVerifiedAt: new Date() },
        });
      }
    } catch {
      await this.prisma.externalJob.update({
        where: { id: job.id },
        data: { lastVerifiedAt: new Date() },
      });
    }

    return {
      reported: true,
      deactivated: confirmedDead,
      message: confirmedDead
        ? 'Thank you. The listing has been verified as closed and removed from the active market.'
        : 'Thank you for reporting. This listing has been queued for review.',
    };
  }

  async getSavedJobs(candidateProfileId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;

    const [saves, total] = await Promise.all([
      this.prisma.externalSavedJob.findMany({
        where: { candidateProfileId },
        orderBy: { savedAt: 'desc' },
        skip,
        take: limit,
        include: {
          externalJob: { select: { ...JOB_CARD_FIELDS, isActive: true } },
        },
      }),
      this.prisma.externalSavedJob.count({ where: { candidateProfileId } }),
    ]);

    return {
      savedJobs: saves.map((s) => ({
        ...s.externalJob,
        savedAt: s.savedAt,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getClickHistory(candidateProfileId: string, page = 1, limit = 20) {
    if (!(await this.assertCandidateProfileExists(candidateProfileId))) {
      return {
        history: [],
        pagination: { page, limit, total: 0, totalPages: 0 },
      };
    }

    const skip = (page - 1) * limit;

    const [clicks, total] = await Promise.all([
      this.prisma.externalJobClick.findMany({
        where: { candidateProfileId },
        orderBy: { clickedAt: 'desc' },
        skip,
        take: limit,
        include: {
          externalJob: {
            select: {
              id: true,
              title: true,
              companyName: true,
              companyLogoUrl: true,
              location: true,
              applyUrl: true,
              isActive: true,
              sourceName: true,
            },
          },
        },
      }),
      this.prisma.externalJobClick.count({ where: { candidateProfileId } }),
    ]);

    return {
      history: clicks,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async resolveCandidateId(user: any): Promise<string | null> {
    if (!user) return null;

    // 1. Direct candidateProfileId check
    if (user.candidateProfileId) {
      const exists = await this.prisma.candidateProfile.findUnique({
        where: { id: user.candidateProfileId },
        select: { id: true },
      });
      if (exists) return exists.id;
    }

    // 2. By auth0Sub
    if (user.auth0Sub) {
      const cand = await this.prisma.candidateProfile.findUnique({
        where: { auth0Sub: user.auth0Sub },
        select: { id: true },
      });
      if (cand) return cand.id;
    }

    // 3. By confirmed email (never match synthetic placeholder emails)
    if (user.emailVerified === true && user.email && !isPlaceholderEmail(user.email)) {
      const cleanEmail = user.email.toLowerCase().trim();
      const cand = await this.prisma.candidateProfile.findFirst({
        where: {
          email: { equals: cleanEmail, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (cand) return cand.id;
    }

    // 4. By user.id only when it matches an actual CandidateProfile row
    if (user.id) {
      const byId = await this.prisma.candidateProfile.findUnique({
        where: { id: user.id },
        select: { id: true },
      });
      if (byId) return byId.id;
    }

    // 5. Demo account fallback (strictly for explicitly flagged demo users)
    const demoEmailEnv = process.env.DEMO_EMAIL?.trim().toLowerCase();
    const isDemo =
      user.isDemoAccount === true ||
      Boolean(demoEmailEnv && user.email?.toLowerCase() === demoEmailEnv);

    if (isDemo) {
      const demoCand = await this.prisma.candidateProfile.findFirst({
        where: { isDemoAccount: true },
        select: { id: true },
      });
      if (demoCand) return demoCand.id;
    }

    // Do NOT fall back to user.id (which could be RecruiterProfile.id or Company User.id).
    return null;
  }

  private fetchCandidateMatchRows(candidateProfileId: string, take: number) {
    return this.prisma.externalJobMatch.findMany({
      where: {
        candidateProfileId,
        externalJob: { isActive: true },
      },
      orderBy: { totalScore: 'desc' },
      take,
      include: {
        externalJob: { select: JOB_CARD_FIELDS },
      },
    });
  }

  private lastSyncCompletedAtMs = 0;

  async getRecommendedJobs(candidateProfileId: string, limit = 20) {
    const cacheKey = `ext-jobs:rec:${candidateProfileId}:${limit}`;
    const cached = await this.cache?.get<{
      items: any[];
      algoAt: number;
      candidateUpdatedAtMs: number;
      cachedAtMs: number;
    }>(cacheKey);

    if (
      cached &&
      cached.algoAt >= MATCH_ALGORITHM_VERSION_AT.getTime() &&
      cached.cachedAtMs >= this.lastSyncCompletedAtMs
    ) {
      const profileMeta = await this.prisma.candidateProfile
        .findUnique({
          where: { id: candidateProfileId },
          select: { updatedAt: true },
        })
        .catch(() => null);
      const profileUpdatedMs = profileMeta?.updatedAt
        ? new Date(profileMeta.updatedAt).getTime()
        : 0;
      if (profileUpdatedMs <= cached.candidateUpdatedAtMs) {
        return this.markSavedJobs(candidateProfileId, cached.items);
      }
    }

    const fetchWindow = Math.max(limit * 3, 60);
    let matches = await this.fetchCandidateMatchRows(
      candidateProfileId,
      fetchWindow,
    );

    const refreshed = await this.ensureFreshCandidateMatches(
      candidateProfileId,
      matches,
    );
    if (refreshed) {
      matches = await this.fetchCandidateMatchRows(
        candidateProfileId,
        fetchWindow,
      );
    }

    const deduped = this.dedupeJobsByCompanyAndTitle(matches, (m) => m.externalJob);

    const qualityMatches = deduped.filter((m) => (m.totalScore ?? 0) >= 40);
    const selected = (qualityMatches.length > 0 ? qualityMatches : deduped).slice(
      0,
      limit,
    );

    const items = selected.map((m) => ({
      ...m.externalJob,
      matchScore: m.totalScore,
      skillsScore: m.skillsScore,
      experienceScore: m.experienceScore,
      roleFitScore: m.roleFitScore,
      preferencesScore: m.preferencesScore,
      matchedSkills: m.matchedSkills,
      missingSkills: m.missingSkills,
    }));

    const profileMeta = await this.prisma.candidateProfile
      .findUnique({
        where: { id: candidateProfileId },
        select: { updatedAt: true },
      })
      .catch(() => null);

    await this.cache?.set?.(
      cacheKey,
      {
        items,
        algoAt: MATCH_ALGORITHM_VERSION_AT.getTime(),
        candidateUpdatedAtMs: profileMeta?.updatedAt
          ? new Date(profileMeta.updatedAt).getTime()
          : 0,
        cachedAtMs: Date.now(),
      },
      180,
    );

    // Marked after caching, so a bookmark shows up right away.
    return this.markSavedJobs(candidateProfileId, items);
  }

  async getStats() {
    const [totalJobs, activeJobs, sourceBreakdown, totalClicks, totalSaves] =
      await Promise.all([
        this.prisma.externalJob.count(),
        this.prisma.externalJob.count({ where: { isActive: true } }),
        this.prisma.externalJob.groupBy({
          by: ['sourceName'],
          where: { isActive: true },
          _count: { id: true },
        }),
        this.prisma.externalJobClick.count(),
        this.prisma.externalSavedJob.count(),
      ]);

    return {
      totalJobs,
      activeJobs,
      sourceBreakdown: sourceBreakdown.map((s) => ({
        source: s.sourceName,
        count: s._count.id,
      })),
      totalClicks,
      totalSaves,
    };
  }

  async triggerManualSync() {
    if (this.manualSyncStatus.status === 'running') {
      return {
        status: 'running',
        message: 'A market sync is already in progress.',
      };
    }

    this.logger.log('Manual sync triggered across all 8 sources...');
    this.manualSyncStatus = {
      status: 'running',
      startedAt: new Date().toISOString(),
      completedAt: null,
      message: 'Syncing jobs from all sources.',
    };

    setImmediate(async () => {
      try {
        await this.aggregation.syncAtsSources();
        await this.aggregation.syncRemoteSources();
        await this.aggregation.syncAggregatorSources();
        await this.matchPrecompute.computeAllMatches();
        this.lastSyncCompletedAtMs = Date.now();
        this.logger.log('Manual sync completed successfully!');
        this.manualSyncStatus = {
          ...this.manualSyncStatus,
          status: 'completed',
          completedAt: new Date().toISOString(),
          message: 'Market sync completed.',
        };
      } catch (err: any) {
        this.logger.error(`Manual sync failed: ${err.message}`, err.stack);
        this.manualSyncStatus = {
          ...this.manualSyncStatus,
          status: 'failed',
          completedAt: new Date().toISOString(),
          message: 'Market sync failed. Check the backend logs for details.',
        };
      }
    });
    return {
      status: 'Sync initiated in background',
      message: 'Syncing jobs from all 8 sources now. It will take 15-30 seconds to populate.',
    };
  }

  getManualSyncStatus() {
    return { ...this.manualSyncStatus };
  }
}


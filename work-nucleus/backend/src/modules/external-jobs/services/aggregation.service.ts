import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import axios from 'axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { GreenhouseConnector } from '../connectors/greenhouse.connector';
import { LeverConnector } from '../connectors/lever.connector';
import { AshbyConnector } from '../connectors/ashby.connector';
import { JobicyConnector } from '../connectors/jobicy.connector';
import { RemotiveConnector } from '../connectors/remotive.connector';
import { RemoteOKConnector } from '../connectors/remoteok.connector';
import { HimalayasConnector, getLinkToCheck } from '../connectors/himalayas.connector';
import { JSearchConnector } from '../connectors/jsearch.connector';
import { NormalizerService, NormalizedJob } from './normalizer.service';
import { IJobSourceConnector, RawExternalJob } from '../connectors/connector.interface';
import { CircuitBreaker } from './circuit-breaker';
import { MOVED_BOARDS, MovedBoard, SEED_COMPANIES } from '../config/seed-companies';
import { OPEN_TO_INDIA, resolveJobPlace } from './job-location.util';
import { isSafePublicUrl, isSafePublicUrlAsync, createSsrfSafeAgent } from './url-safety.util';

/**
 * Stored in the otherwise unused `applyType` column when an admin hides a job, so that the sync
 * can tell it from a job that closed and may reopen.
 */
export const HIDDEN_BY_ADMIN = 'hidden';

/** One new board can hold hundreds of jobs, so an existing database gets only a few per sync. */
const NEW_BOARDS_PER_SYNC = 5;

/** Remote job boards only list recent jobs, so a job that stays away for two weeks is gone. */
const REMOTE_BOARDS = ['jobicy', 'remotive', 'remoteok', 'himalayas'];
const REMOTE_BOARD_EXPIRY_DAYS = 14;
const EXPIRY_DAYS = 45;

/** Sources that are no longer synced. Their jobs are closed but stay in the database. */
export const RETIRED_SOURCES = ['careerjet'];

/** Closed jobs are kept this long, in case the employer opens them again. */
const KEEP_CLOSED_DAYS = 90;
/** Keeps one cleanup short. The rest follows the next night. */
const MAX_PURGED_PER_RUN = 5_000;

/** `companySlug` of the settings row that holds the last result of a feed with many companies. */
export const WHOLE_FEED = 'all';

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

const MOVED_BOARD_KEYS = new Set(MOVED_BOARDS.map((b) => `${b.sourceName}/${b.slug}`));

export interface SyncResult {
  source: string;
  fetched: number;
  created: number;
  updated: number;
  skipped: number;
  deactivated?: number;
  errors: string[];
  durationMs: number;
}

const emptyResult = (source: string): SyncResult => ({
  source,
  fetched: 0,
  created: 0,
  updated: 0,
  skipped: 0,
  errors: [],
  durationMs: 0,
});

@Injectable()
export class AggregationService {
  private readonly logger = new Logger(AggregationService.name);
  private readonly circuitBreaker = new CircuitBreaker(3, 30);

  constructor(
    private readonly prisma: PrismaService,
    private readonly normalizer: NormalizerService,
    private readonly greenhouse: GreenhouseConnector,
    private readonly lever: LeverConnector,
    private readonly ashby: AshbyConnector,
    private readonly jobicy: JobicyConnector,
    private readonly remotive: RemotiveConnector,
    private readonly remoteok: RemoteOKConnector,
    private readonly himalayas: HimalayasConnector,
    private readonly jsearch: JSearchConnector,
  ) {}

  /**
   * Sync all ATS board sources (Greenhouse, Lever, Ashby).
   */
  async syncAtsSources(): Promise<SyncResult[]> {
    const results: SyncResult[] = [];

    await this.seedDefaultSources();
    const configs = await this.prisma.jobSourceConfig.findMany({
      where: { isActive: true },
    });

    const grouped: Record<string, typeof configs> = {};
    for (const config of configs) {
      (grouped[config.sourceName] ??= []).push(config);
    }

    const connectorMap: Record<string, IJobSourceConnector> = {
      greenhouse: this.greenhouse,
      lever: this.lever,
      ashby: this.ashby,
    };

    for (const [sourceName, boards] of Object.entries(grouped)) {
      const connector = connectorMap[sourceName];
      if (!connector) continue;

      if (this.circuitBreaker.isOpen(sourceName)) {
        this.logger.warn(
          `Skipping ${sourceName} — circuit breaker is open`,
        );
        results.push({
          source: sourceName,
          fetched: 0, created: 0, updated: 0, skipped: 0,
          errors: ['Circuit breaker open — skipped'],
          durationMs: 0,
        });
        continue;
      }

      const start = Date.now();
      const syncResult: SyncResult = { ...emptyResult(sourceName), deactivated: 0 };

      // One board at a time: only one feed is in memory, and an error stays with its own board.
      for (const board of boards) {
        await this.syncBoard(connector, board, syncResult);
      }

      syncResult.durationMs = Date.now() - start;
      results.push(syncResult);

      if (syncResult.errors.length === 0 || syncResult.created > 0) {
        this.circuitBreaker.recordSuccess(sourceName);
      } else if (syncResult.fetched === 0 && syncResult.errors.length > 0) {
        this.circuitBreaker.recordFailure(sourceName);
      }

      this.logger.log(
        `Synced ${sourceName}: ${syncResult.fetched} fetched, ${syncResult.created} created, ${syncResult.updated} updated, ${syncResult.skipped} skipped in ${syncResult.durationMs}ms`,
      );
    }

    return results;
  }

  /** Fetches one company's board, saves its jobs and closes the ones that are gone. */
  private async syncBoard(
    connector: IJobSourceConnector,
    board: { companySlug: string; companyName?: string },
    total: SyncResult,
  ): Promise<void> {
    const { sourceName } = connector;
    const { companySlug: slug, companyName } = board;
    const result = emptyResult(sourceName);

    let jobs: RawExternalJob[] = [];
    try {
      const feed = await connector.fetchJobs([slug]);
      jobs = companyName ? feed.jobs.map((job) => ({ ...job, companyName })) : feed.jobs;
      result.fetched = feed.totalFetched;
      result.errors.push(...feed.errors);
    } catch (err: any) {
      result.errors.push(`Fatal: ${err.message}`);
    }
    const fetchFailed = result.errors.length > 0;

    const wanted = MOVED_BOARD_KEYS.has(`${sourceName}/${slug}`)
      ? jobs.filter((job) =>
          OPEN_TO_INDIA.includes(resolveJobPlace(job, job.isRemote === true).country),
        )
      : jobs;
    // The unwanted jobs still help to recognise the company's repeated text.
    const sample = wanted === jobs ? jobs : [...wanted, ...jobs.slice(0, 150)];
    await this.saveJobs(
      wanted,
      this.normalizer.findRepeatedText(sample, companyName || slug),
      sourceName,
      result,
    );

    // ── Delta Deactivation Safeguard ──────────────────────────────
    // FAIL-SAFE 1: If there was an error fetching this company's feed, DO NOT deactivate anything.
    // FAIL-SAFE 2: Only deactivate if the company explicitly returned active jobs.
    // If an ATS returned 0 jobs unexpectedly, do NOT purge the company catalog immediately;
    // let the daily expiry worker handle long-term stale jobs to avoid purging on empty transient feeds.
    if (fetchFailed) {
      this.logger.warn(`[Delta Deactivation] Skipping ${sourceName}/${slug} — fetch had errors`);
    } else if (jobs.length > 0) {
      try {
        const closed = await this.prisma.externalJob.updateMany({
          where: {
            sourceName,
            sourceCompanySlug: slug,
            isActive: true,
            sourceId: { notIn: wanted.map((job) => job.sourceId) },
          },
          data: { isActive: false },
        });
        if (closed.count > 0) {
          total.deactivated = (total.deactivated ?? 0) + closed.count;
          this.logger.log(
            `[Delta Deactivation] Marked ${closed.count} closed jobs as inactive for ${sourceName}/${slug}`,
          );
        }
      } catch (err: any) {
        this.logger.warn(
          `[Delta Deactivation] Error updating ${sourceName}/${slug}: ${err.message}`,
        );
      }
    }

    await this.prisma.jobSourceConfig.updateMany({
      where: { sourceName, companySlug: slug },
      data: this.describeResult(result),
    });

    total.fetched += result.fetched;
    total.created += result.created;
    total.updated += result.updated;
    total.skipped += result.skipped;
    total.errors.push(...result.errors);
  }

  /** Cleans and saves jobs, and adds the outcome to `result`. */
  private async saveJobs(
    jobs: RawExternalJob[],
    repeatedText: Set<string>,
    sourceName: string,
    result: SyncResult,
  ): Promise<void> {
    for (const rawJob of jobs) {
      try {
        const normalized = this.normalizer.normalize(rawJob, sourceName, repeatedText);
        const upsertResult = await this.upsertJob(normalized);
        if (upsertResult === 'created') result.created++;
        else if (upsertResult === 'updated') result.updated++;
        else result.skipped++;
      } catch (err: any) {
        result.errors.push(`Failed to upsert job ${rawJob.sourceId}: ${err.message}`);
        result.skipped++;
      }
    }
  }

  /** Same as `saveJobs`, for feeds that mix many companies. */
  private async saveMixedJobs(
    jobs: RawExternalJob[],
    sourceName: string,
    result: SyncResult,
  ): Promise<void> {
    const byCompany = new Map<string, RawExternalJob[]>();
    for (const job of jobs) {
      const companyJobs = byCompany.get(job.companyName);
      if (companyJobs) companyJobs.push(job);
      else byCompany.set(job.companyName, [job]);
    }
    for (const [companyName, companyJobs] of byCompany) {
      const repeatedText = this.normalizer.findRepeatedText(companyJobs, companyName);
      await this.saveJobs(companyJobs, repeatedText, sourceName, result);
    }
  }

  /**
   * Sync remote job board sources (Jobicy, Remotive, RemoteOK, Himalayas).
   */
  async syncRemoteSources(): Promise<SyncResult[]> {
    return this.syncMixedFeeds([this.jobicy, this.remotive, this.remoteok, this.himalayas]);
  }

  /**
   * Sync aggregator sources (JSearch) — Indian market focus.
   * These connectors require API keys and have rate limits.
   */
  async syncAggregatorSources(): Promise<SyncResult[]> {
    return this.syncMixedFeeds([this.jsearch]);
  }

  private async syncMixedFeeds(connectors: IJobSourceConnector[]): Promise<SyncResult[]> {
    const results: SyncResult[] = [];

    for (const connector of connectors) {
      const { sourceName } = connector;
      const syncResult = emptyResult(sourceName);
      results.push(syncResult);

      if (this.circuitBreaker.isOpen(sourceName)) {
        this.logger.warn(`Skipping ${sourceName} — circuit breaker is open`);
        syncResult.errors.push('Circuit breaker open — skipped');
        continue;
      }

      const start = Date.now();
      try {
        const feed = await connector.fetchJobs();
        syncResult.fetched = feed.totalFetched;
        syncResult.errors.push(...feed.errors);
        await this.saveMixedJobs(feed.jobs, sourceName, syncResult);
      } catch (err: any) {
        syncResult.errors.push(`Fatal: ${err.message}`);
      }
      syncResult.durationMs = Date.now() - start;

      if (syncResult.errors.length === 0 || syncResult.created > 0) {
        this.circuitBreaker.recordSuccess(sourceName);
      } else if (syncResult.fetched === 0) {
        this.circuitBreaker.recordFailure(sourceName);
      }
      await this.saveFeedStatus(syncResult);

      this.logger.log(
        `Synced ${sourceName}: ${syncResult.fetched} fetched, ${syncResult.created} created, ${syncResult.updated} updated in ${syncResult.durationMs}ms`,
      );
    }

    return results;
  }

  /** How the last sync of a board or feed went, in the form the admin page reads. */
  private describeResult(result: SyncResult) {
    return {
      lastSyncAt: new Date(),
      lastSyncStatus: result.errors.length > 0 ? 'partial' : 'success',
      lastSyncCount: result.created + result.updated,
      errorMessage: result.errors.slice(0, 3).join('; ').slice(0, 1000) || null,
    };
  }

  private async saveFeedStatus(result: SyncResult): Promise<void> {
    const key = { sourceName: result.source, companySlug: WHOLE_FEED };
    const status = this.describeResult(result);
    try {
      await this.prisma.jobSourceConfig.upsert({
        where: { sourceName_companySlug: key },
        create: { ...key, companyName: 'All companies', ...status },
        update: status,
        select: { id: true },
      });
    } catch (err: any) {
      this.logger.warn(`Could not save the sync result of ${result.source}: ${err.message}`);
    }
  }

  /**
   * Upsert a normalized job into the database.
   */
  private async upsertJob(
    job: NormalizedJob,
  ): Promise<'created' | 'updated' | 'skipped'> {
    const existing = await this.prisma.externalJob.findUnique({
      where: {
        sourceName_sourceId: {
          sourceName: job.sourceName,
          sourceId: job.sourceId,
        },
      },
      select: {
        id: true,
        contentHash: true,
        isActive: true,
        applyType: true,
        requiredExperience: true,
        lastSyncedAt: true,
      },
    });

    const isHidden = existing?.applyType === HIDDEN_BY_ADMIN;
    const isActive = job.isActive && !isHidden;

    const jobData = {
      sourceCompanySlug: job.sourceCompanySlug,
      title: job.title,
      companyName: job.companyName,
      // Prisma skips undefined fields, which would keep an old wrong city or salary on the row.
      companyLogoUrl: job.companyLogoUrl ?? null,
      location: job.location ?? null,
      city: job.city ?? null,
      state: job.state ?? null,
      country: job.country,
      isRemote: job.isRemote,
      workplaceType: job.workplaceType ?? null,
      salaryMin: job.salaryMin ?? null,
      salaryMax: job.salaryMax ?? null,
      salaryCurrency: job.salaryCurrency ?? null,
      salaryPeriod: job.salaryPeriod ?? null,
      salaryRaw: job.salaryRaw ?? null,
      descriptionHtml: job.descriptionHtml ?? null,
      descriptionPlain: job.descriptionPlain ?? null,
      descriptionSnippet: job.descriptionSnippet ?? null,
      employmentType: job.employmentType ?? null,
      department: job.department ?? null,
      team: job.team ?? null,
      extractedSkills: job.extractedSkills,
      tags: job.tags,
      experienceLevel: job.experienceLevel ?? null,
      requiredExperience: job.requiredExperience ?? null,
      applyUrl: job.applyUrl,
      applyType: isHidden ? HIDDEN_BY_ADMIN : job.applyType,
      contentHash: job.contentHash,
      urlHash: job.urlHash,
      isActive,
      postedAt: job.postedAt ?? null,
      expiresAt: job.expiresAt ?? null,
      lastSyncedAt: new Date(),
    };

    if (existing) {
      if (existing.contentHash === job.contentHash) {
        const nextRequiredExp = job.requiredExperience ?? null;
        const lastSyncedAgeMs = existing.lastSyncedAt
          ? Date.now() - new Date(existing.lastSyncedAt).getTime()
          : Infinity;
        // Skip redundant lastSyncedAt touches inside 18h (expiry cutoff is 14d or more).
        const needsRefresh =
          existing.isActive !== isActive ||
          lastSyncedAgeMs >= 18 * 60 * 60 * 1000 ||
          (existing.requiredExperience !== undefined &&
            existing.requiredExperience !== nextRequiredExp);

        if (needsRefresh) {
          await this.prisma.externalJob.update({
            where: { id: existing.id },
            data: {
              lastSyncedAt: new Date(),
              requiredExperience: nextRequiredExp,
              postedAt: job.postedAt ?? null,
              expiresAt: job.expiresAt ?? null,
              isActive,
            },
            select: { id: true },
          });
        }
        return 'skipped';
      }

      await this.prisma.externalJob.update({
        where: { id: existing.id },
        data: jobData,
        select: { id: true },
      });
      return 'updated';
    }

    await this.prisma.externalJob.create({
      data: {
        sourceName: job.sourceName,
        sourceId: job.sourceId,
        ...jobData,
      },
      select: { id: true },
    });
    return 'created';
  }

  /**
   * Get circuit breaker status for monitoring.
   */
  getCircuitBreakerStatus() {
    return this.circuitBreaker.getStatus();
  }

  /**
   * Closes the jobs that no sync has seen for a while: two weeks for remote boards, 45 days for the
   * rest. Jobs past their own end date and jobs of retired sources close as well.
   */
  async markExpiredJobs(): Promise<number> {
    const result = await this.prisma.externalJob.updateMany({
      where: {
        isActive: true,
        OR: [
          { lastSyncedAt: { lt: daysAgo(EXPIRY_DAYS) } },
          {
            sourceName: { in: REMOTE_BOARDS },
            lastSyncedAt: { lt: daysAgo(REMOTE_BOARD_EXPIRY_DAYS) },
          },
          { expiresAt: { lt: new Date() } },
          { sourceName: { in: RETIRED_SOURCES } },
        ],
      },
      data: { isActive: false },
    });

    this.logger.log(
      `Marked ${result.count} jobs as expired (not synced in ${EXPIRY_DAYS}+ days, remote boards ${REMOTE_BOARD_EXPIRY_DAYS}+ days)`,
    );
    return result.count;
  }

  /**
   * Deletes jobs that closed long ago. Deleting a job also deletes its bookmarks, clicks and
   * matches, so a job that has any of those always stays. So does a job that an admin hid: without
   * its row, the next sync would show it again.
   */
  async purgeClosedJobs(): Promise<number> {
    const result = await this.prisma.externalJob.deleteMany({
      where: {
        isActive: false,
        updatedAt: { lt: daysAgo(KEEP_CLOSED_DAYS) },
        applyType: { not: HIDDEN_BY_ADMIN },
        sourceName: { notIn: RETIRED_SOURCES },
        savedBy: { none: {} },
        clicks: { none: {} },
        matches: { none: {} },
      },
      limit: MAX_PURGED_PER_RUN,
    });

    this.logger.log(
      `Deleted ${result.count} jobs that closed ${KEEP_CLOSED_DAYS}+ days ago and that nobody used`,
    );
    return result.count;
  }

  /**
   * Safe URL Health-Check Probe:
   * Verifies a batch of active job URLs.
   * Only deactivates if HTTP 404 or 410 is explicitly received.
   * Any timeouts, 403 (Cloudflare/bot protection), 429, or 5xx server errors
   * NEVER cause deactivation.
   */
  async verifyJobUrls(
    batchSize = 25,
  ): Promise<{ checked: number; deactivated: number; verified: number }> {
    const jobs = await this.pickJobsToVerify(batchSize);

    if (jobs.length === 0) {
      return { checked: 0, deactivated: 0, verified: 0 };
    }

    let deactivated = 0;
    let verified = 0;

    const { httpAgent, httpsAgent } = createSsrfSafeAgent();

    for (const job of jobs) {
      try {
        const link = getLinkToCheck(job.applyUrl);
        const isSafe = await isSafePublicUrlAsync(link);
        if (!isSafe) {
          this.logger.warn(
            `[SSRF Prevention] Skipped unsafe job applyUrl for ${job.id}: ${job.applyUrl}`,
          );
          continue;
        }

        const response = await axios.get(link, {
          timeout: 6000,
          maxRedirects: 3,
          httpAgent,
          httpsAgent,
          beforeRedirect: (options: any) => {
            const redirectUrl =
              options.href ||
              `${options.protocol || 'http:'}//${options.host}${options.path || ''}`;
            if (!isSafePublicUrl(redirectUrl)) {
              throw new Error(`SSRF Prevention: Blocked redirect to ${redirectUrl}`);
            }
          },
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            Accept:
              'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
          validateStatus: () => true, // Don't throw on non-2xx so we inspect exact status
          responseType: 'stream',
        });
        // Only the status matters, so the page itself is never downloaded.
        response.data?.destroy?.();

        // ONLY HTTP 404 (Not Found) or 410 (Gone) confirms the job posting was removed
        if (response.status === 404 || response.status === 410) {
          await this.prisma.externalJob.update({
            where: { id: job.id },
            data: { isActive: false, lastVerifiedAt: new Date() },
            select: { id: true },
          });
          deactivated++;
          this.logger.log(
            `[URL Health-Check] Deactivated job ${job.id} (${job.companyName}) — returned HTTP ${response.status}`,
          );
        } else {
          // Status 200, 301, 302, or 403/429/503 -> Keep active, update lastVerifiedAt
          await this.prisma.externalJob.update({
            where: { id: job.id },
            data: { lastVerifiedAt: new Date() },
            select: { id: true },
          });
          verified++;
        }
      } catch (err: any) {
        // Network timeout / DNS issue: NEVER deactivate on network errors
        await this.prisma.externalJob.update({
          where: { id: job.id },
          data: { lastVerifiedAt: new Date() },
          select: { id: true },
        });
        verified++;
      }
    }

    this.logger.log(
      `[URL Health-Check] Checked ${jobs.length} jobs: ${verified} verified active, ${deactivated} confirmed dead (404/410)`,
    );

    return { checked: jobs.length, deactivated, verified };
  }

  /**
   * Company boards list all their jobs, so the sync itself closes what is gone. Other feeds only
   * list recent jobs. The jobs that left such a feed are checked first, then the rest in turn.
   */
  private async pickJobsToVerify(batchSize: number) {
    const query = {
      orderBy: [
        { lastVerifiedAt: { sort: 'asc', nulls: 'first' } },
        { postedAt: 'desc' },
      ],
      select: { id: true, applyUrl: true, sourceName: true, companyName: true },
    } satisfies Prisma.ExternalJobFindManyArgs;

    const missing = await this.prisma.externalJob.findMany({
      ...query,
      where: {
        isActive: true,
        lastSyncedAt: { lt: daysAgo(2) },
        OR: [{ lastVerifiedAt: null }, { lastVerifiedAt: { lt: daysAgo(2) } }],
      },
      take: batchSize,
    });
    if (missing.length >= batchSize) return missing;

    const others = await this.prisma.externalJob.findMany({
      ...query,
      where: { isActive: true, id: { notIn: missing.map((job) => job.id) } },
      take: batchSize - missing.length,
    });
    return [...new Map([...missing, ...others].map((job) => [job.id, job])).values()];
  }

  /**
   * Adds the boards from the seed file that the database does not know yet: all of them on an empty
   * database, otherwise a few per run. Known boards are never touched, so a source that an admin
   * removed stays removed.
   */
  async seedDefaultSources(): Promise<number> {
    const known = await this.prisma.jobSourceConfig.findMany({
      // Rows for whole feeds only hold a status. They do not mean that the boards were added.
      where: { companySlug: { not: WHOLE_FEED } },
      select: { sourceName: true, companySlug: true, isActive: true },
    });
    const isOn = new Map(known.map((c) => [`${c.sourceName}/${c.companySlug}`, c.isActive]));
    const boards: MovedBoard[] = [
      ...MOVED_BOARDS,
      ...Object.entries(SEED_COMPANIES).flatMap(([sourceName, companies]) =>
        companies.map((company) => ({ ...company, sourceName, replaces: [] })),
      ),
    ];
    const missing = boards.filter((b) => !isOn.has(`${b.sourceName}/${b.slug}`));
    const added = known.length === 0 ? missing : missing.slice(0, NEW_BOARDS_PER_SYNC);

    for (const { sourceName, slug, name, replaces } of added) {
      const replaced = replaces.filter((key) => isOn.has(key));
      await this.prisma.jobSourceConfig.upsert({
        where: { sourceName_companySlug: { sourceName, companySlug: slug } },
        create: {
          sourceName,
          companySlug: slug,
          companyName: name,
          // A company that an admin removed does not come back through its new board.
          isActive: replaced.length === 0 || replaced.some((key) => isOn.get(key)),
        },
        update: {},
        select: { id: true },
      });
      for (const key of replaced) {
        await this.retireBoard(key, `${sourceName}/${slug}`);
      }
    }

    const count = added.length;
    this.logger.log(
      `Seeded ${count} default job sources into JobSourceConfig`,
    );
    return count;
  }

  /** Switches off a board that no longer exists, together with the jobs it left behind. */
  private async retireBoard(key: string, movedTo: string): Promise<void> {
    const [sourceName, companySlug] = key.split('/');
    await this.prisma.jobSourceConfig.updateMany({
      where: { sourceName, companySlug },
      data: { isActive: false, errorMessage: `Moved to ${movedTo}` },
    });
    await this.prisma.externalJob.updateMany({
      where: { sourceName, sourceCompanySlug: companySlug, isActive: true },
      data: { isActive: false },
    });
  }
}

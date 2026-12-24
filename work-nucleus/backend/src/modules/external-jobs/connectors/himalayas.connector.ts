import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { IJobSourceConnector, RawExternalJob, SourceFetchResult } from './connector.interface';
import { describeFetchError } from './fetch-error.util';

/** The newest jobs only. All 6,000+ would crowd out the other sources and slow down the server. */
const MAX_JOBS = 120;
/** A page holds 20 jobs. The extra page makes up for jobs that move between pages while we read. */
const MAX_PAGES = 7;

const toIsoDate = (seconds: unknown) =>
  typeof seconds === 'number' && seconds > 0 ? new Date(seconds * 1000).toISOString() : undefined;

/**
 * Himalayas public API: remote jobs that name India as a place to work from. Needs no key.
 * Terms (https://himalayas.app/terms#api): the apply link stays exactly as given, every job shows a
 * link to Himalayas, closed jobs are removed, and jobs are never passed on, for example in a public
 * feed or in JobPosting structured data.
 */
@Injectable()
export class HimalayasConnector implements IJobSourceConnector {
  private readonly logger = new Logger(HimalayasConnector.name);
  readonly sourceName = 'himalayas';
  readonly sourceType = 'remote_board' as const;

  private readonly BASE_URL = 'https://himalayas.app/jobs/api/search';

  async fetchJobs(): Promise<SourceFetchResult> {
    const byId = new Map<string, RawExternalJob>();
    const errors: string[] = [];

    try {
      for (let page = 1; page <= MAX_PAGES && byId.size < MAX_JOBS; page++) {
        // The API has a request limit, so the pages are not read all at once.
        if (page > 1) await new Promise((r) => setTimeout(r, 500));
        const { data } = await axios.get(this.BASE_URL, {
          params: {
            country: 'IN',
            exclude_worldwide: true,
            ai_training: 'hide',
            sort: 'recent',
            page,
          },
          timeout: 15000,
        });
        if (!Array.isArray(data?.jobs)) throw new Error('Unexpected response format');
        if (data.jobs.length === 0) break;

        for (const job of data.jobs) {
          if (job?.guid && job.applicationLink && !byId.has(job.guid)) {
            byId.set(job.guid, this.mapJob(job));
          }
        }
      }
    } catch (err: any) {
      const msg = `Himalayas: ${describeFetchError(err)}`;
      this.logger.warn(msg);
      errors.push(msg);
    }

    const jobs = [...byId.values()].slice(0, MAX_JOBS);
    return { jobs, totalFetched: jobs.length, errors };
  }

  async fetchJobsForCompany(): Promise<RawExternalJob[]> {
    const result = await this.fetchJobs();
    return result.jobs;
  }

  private mapJob(job: any): RawExternalJob {
    return {
      sourceId: job.guid,
      title: job.title || 'Untitled',
      companyName: job.companyName || 'Unknown',
      companyLogoUrl: job.companyLogo || undefined,
      locationRaw: this.describePlaces(job.locationRestrictions || []),
      isRemote: true,
      workplaceType: 'Remote',
      descriptionHtml: job.description || '',
      salaryMin: job.minSalary || undefined,
      salaryMax: job.maxSalary || undefined,
      salaryCurrency: job.currency || undefined,
      salaryPeriod: job.salaryPeriod || undefined,
      employmentType: this.mapEmploymentType(job.employmentType),
      department: job.parentCategories?.[0] || undefined,
      tags: (job.categories || []).map((name: string) => name.replace(/-/g, ' ')),
      applyUrl: job.applicationLink,
      postedAt: toIsoDate(job.pubDate),
      expiresAt: toIsoDate(job.expiryDate),
    };
  }

  /** Some jobs list more than 100 countries: "India and 106 other countries". */
  private describePlaces(countries: string[]): string {
    if (countries.length === 0) return 'Worldwide';
    const indiaFirst = [...countries].sort((a, b) => +(b === 'India') - +(a === 'India'));
    return indiaFirst.length <= 4
      ? indiaFirst.join(', ')
      : `${indiaFirst[0]} and ${indiaFirst.length - 1} other countries`;
  }

  private mapEmploymentType(type?: string): string | undefined {
    const known: Record<string, string> = {
      'Full Time': 'FullTime',
      'Part Time': 'PartTime',
      Contractor: 'Contract',
      Temporary: 'Contract',
      Intern: 'Internship',
    };
    return known[type || ''];
  }
}

/**
 * The address that tells whether a job is still open. Himalayas refuses automated visits to its job
 * pages, so a closed job would never be noticed there. It answers here instead: 200 for an open job,
 * 410 for a closed one, 404 for an unknown one. All other links stay as they are.
 */
export function getLinkToCheck(applyUrl: string): string {
  return applyUrl.replace(
    /^https:\/\/himalayas\.app\/(companies\/[^/?#]+\/jobs\/[^/?#]+)(?:[?#].*)?$/,
    'https://himalayas.app/jobs/api/$1',
  );
}

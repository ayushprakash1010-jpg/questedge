import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import {
  IJobSourceConnector,
  RawExternalJob,
  SourceFetchResult,
} from './connector.interface';
import { describeFetchError, isRefused } from './fetch-error.util';

const SEARCHES = [
  'software engineer India',
  'frontend developer India',
  'backend developer India',
  'data scientist Bangalore',
  'product manager India',
  'full stack developer India',
];

/**
 * Every search costs one of the 200 free requests a month, also in a manual sync. Two a day use
 * about 60. Each search then runs every third day, and looks back a week, so little is missed.
 */
const SEARCHES_PER_DAY = 2;

function searchesOfToday(): string[] {
  const day = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
  const start = (day * SEARCHES_PER_DAY) % SEARCHES.length;
  return SEARCHES.slice(start, start + SEARCHES_PER_DAY);
}

/**
 * JSearch (via RapidAPI) connector.
 * Legally queries the Google for Jobs index which itself indexes Naukri, LinkedIn, etc.
 * Free tier: 200 requests/month. Requires RAPIDAPI_KEY env var.
 * Indian market focus.
 */
@Injectable()
export class JSearchConnector implements IJobSourceConnector {
  private readonly logger = new Logger(JSearchConnector.name);
  readonly sourceName = 'jsearch';
  readonly sourceType = 'aggregator' as const;

  private readonly BASE_URL =
    'https://jsearch.p.rapidapi.com/search-v2';
  /** The provider advises up to 60 seconds. */
  private readonly TIMEOUT_MS = 60000;
  private readonly apiKey: string;

  constructor(private readonly config: ConfigService) {
    this.apiKey = this.config.get<string>('RAPIDAPI_KEY', '');
  }

  async fetchJobs(slugs?: string[]): Promise<SourceFetchResult> {
    if (!this.apiKey) {
      return {
        jobs: [],
        totalFetched: 0,
        errors: ['JSearch: RAPIDAPI_KEY not configured'],
      };
    }

    const allJobs: RawExternalJob[] = [];
    const errors: string[] = [];

    const seenIds = new Set<string>();

    for (const query of searchesOfToday()) {
      try {
        const { data } = await axios.get(this.BASE_URL, {
          params: {
            query,
            num_pages: '1',
            country: 'in',
            date_posted: 'week',
          },
          headers: {
            'X-RapidAPI-Key': this.apiKey,
            'X-RapidAPI-Host': 'jsearch.p.rapidapi.com',
          },
          timeout: this.TIMEOUT_MS,
        });

        const jobs = this.readJobs(data);
        for (const job of jobs) {
          const mapped = this.mapJob(job);
          if (!seenIds.has(mapped.sourceId)) {
            seenIds.add(mapped.sourceId);
            allJobs.push(mapped);
          }
        }

        // Rate limiting
        await new Promise((r) => setTimeout(r, 1000));
      } catch (err: any) {
        const msg = `JSearch (${query}): ${describeFetchError(err)}`;
        this.logger.warn(msg);
        errors.push(msg);
        // If 429 rate-limited, stop all further queries
        if (err.response?.status === 429) {
          errors.push('JSearch: Rate limit reached, stopping further queries');
          break;
        }
        if (isRefused(err)) break;
      }
    }

    this.logger.log(`JSearch fetched ${allJobs.length} jobs`);
    return { jobs: allJobs, totalFetched: allJobs.length, errors };
  }

  async fetchJobsForCompany(slug: string): Promise<RawExternalJob[]> {
    if (!this.apiKey) return [];

    try {
      const { data } = await axios.get(this.BASE_URL, {
        params: {
          query: `${slug} India`,
          num_pages: '1',
          country: 'in',
        },
        headers: {
          'X-RapidAPI-Key': this.apiKey,
          'X-RapidAPI-Host': 'jsearch.p.rapidapi.com',
        },
        timeout: this.TIMEOUT_MS,
      });

      return this.readJobs(data).map((j) => this.mapJob(j));
    } catch (err: any) {
      this.logger.warn(`JSearch company search (${slug}): ${err.message}`);
      return [];
    }
  }

  /** `/search-v2` answers with `data: { jobs, cursor }`; the older `/search` had the list in `data`. */
  private readJobs(body: any): any[] {
    const jobs = Array.isArray(body?.data) ? body.data : body?.data?.jobs;
    if (!Array.isArray(jobs)) throw new Error('Unexpected response format');
    return jobs;
  }

  private mapJob(job: any): RawExternalJob {
    return {
      sourceId: `js-${job.job_id || this.hashString(job.job_apply_link || job.job_title)}`,
      title: job.job_title || 'Untitled',
      companyName: job.employer_name || 'Unknown',
      companyLogoUrl: job.employer_logo || undefined,
      locationRaw: this.buildLocation(job),
      city: job.job_city || undefined,
      state: job.job_state || undefined,
      country: job.job_country || 'India',
      isRemote: job.job_is_remote || false,
      workplaceType: job.job_is_remote ? 'Remote' : 'Onsite',
      descriptionHtml: job.job_description || '',
      salaryMin: job.job_min_salary ? Number(job.job_min_salary) : undefined,
      salaryMax: job.job_max_salary ? Number(job.job_max_salary) : undefined,
      salaryCurrency: job.job_salary_currency || 'INR',
      salaryPeriod: job.job_salary_period || 'YEAR',
      employmentType: this.mapEmploymentType(job.job_employment_type),
      tags: job.job_highlights?.Qualifications?.slice(0, 10) || [],
      applyUrl: job.job_apply_link || '',
      postedAt: job.job_posted_at_datetime_utc || undefined,
      expiresAt: job.job_offer_expiration_datetime_utc || undefined,
      metadata: {
        publisher: job.job_publisher || undefined,
        googleJobId: job.job_google_link || undefined,
      },
    };
  }

  private buildLocation(job: any): string {
    const parts = [job.job_city, job.job_state, job.job_country].filter(Boolean);
    return parts.join(', ') || 'Remote';
  }

  private mapEmploymentType(type?: string): string | undefined {
    if (!type) return undefined;
    const t = type.toUpperCase();
    if (t.includes('FULL')) return 'FullTime';
    if (t.includes('PART')) return 'PartTime';
    if (t.includes('CONTRACT') || t.includes('CONTRACTOR'))
      return 'Contract';
    if (t.includes('INTERN')) return 'Internship';
    return 'FullTime';
  }

  private hashString(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(36);
  }
}


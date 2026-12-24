import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { IJobSourceConnector, RawExternalJob, SourceFetchResult } from './connector.interface';
import { namesAPlace, workplaceFromText } from '../services/job-location.util';

@Injectable()
export class GreenhouseConnector implements IJobSourceConnector {
  private readonly logger = new Logger(GreenhouseConnector.name);
  readonly sourceName = 'greenhouse';
  readonly sourceType = 'ats_board' as const;

  private readonly BASE_URL = 'https://boards-api.greenhouse.io/v1/boards';

  async fetchJobs(slugs: string[]): Promise<SourceFetchResult> {
    const allJobs: RawExternalJob[] = [];
    const errors: string[] = [];

    for (const slug of slugs) {
      try {
        const jobs = await this.fetchJobsForCompany(slug);
        allJobs.push(...jobs);
        // Polite crawling: 500ms delay between companies
        await this.delay(500);
      } catch (err: any) {
        const msg = `Greenhouse [${slug}]: ${err.message}`;
        this.logger.warn(msg);
        errors.push(msg);
      }
    }

    return { jobs: allJobs, totalFetched: allJobs.length, errors };
  }

  async fetchJobsForCompany(slug: string): Promise<RawExternalJob[]> {
    const url = `${this.BASE_URL}/${slug}/jobs?content=true`;
    const { data } = await axios.get(url, { timeout: 15000 });

    if (!data?.jobs || !Array.isArray(data.jobs)) {
      return [];
    }

    return data.jobs.map((job: any) => this.mapJob(job, slug));
  }

  private mapJob(job: any, slug: string): RawExternalJob {
    const location = job.location?.name || '';
    const offices: string[] = (job.offices || []).map((o: any) => o.name).filter(Boolean);
    const workplaceType = workplaceFromText(location);

    return {
      sourceId: String(job.id),
      title: job.title || 'Untitled',
      companyName: job.company_name?.trim() || slug,
      companySlug: slug,
      // Some boards only write "Hybrid" or "N/A" here, and keep the real place in the offices.
      locationRaw: namesAPlace(location) ? location : [...new Set(offices)].join('; ') || location,
      isRemote: workplaceType === 'Remote',
      workplaceType,
      descriptionHtml: job.content || '',
      department: job.departments?.[0]?.name || undefined,
      applyUrl: job.absolute_url || `https://boards.greenhouse.io/${slug}/jobs/${job.id}`,
      // updated_at is the last edit time, not when the role was first published.
      // Only use Greenhouse's publication timestamp when the board provides it.
      postedAt: job.first_published || undefined,
      tags: (job.departments || []).map((d: any) => d.name).filter(Boolean),
      metadata: {
        offices,
        internalJobId: job.internal_job_id,
      },
    };
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

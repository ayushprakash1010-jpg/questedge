import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { IJobSourceConnector, RawExternalJob, SourceFetchResult } from './connector.interface';
import { workplaceFromText } from '../services/job-location.util';

@Injectable()
export class AshbyConnector implements IJobSourceConnector {
  private readonly logger = new Logger(AshbyConnector.name);
  readonly sourceName = 'ashby';
  readonly sourceType = 'ats_board' as const;

  private readonly BASE_URL = 'https://api.ashbyhq.com/posting-api/job-board';

  async fetchJobs(slugs: string[]): Promise<SourceFetchResult> {
    const allJobs: RawExternalJob[] = [];
    const errors: string[] = [];

    for (const slug of slugs) {
      try {
        const jobs = await this.fetchJobsForCompany(slug);
        allJobs.push(...jobs);
        await this.delay(500);
      } catch (err: any) {
        const msg = `Ashby [${slug}]: ${err.message}`;
        this.logger.warn(msg);
        errors.push(msg);
      }
    }

    return { jobs: allJobs, totalFetched: allJobs.length, errors };
  }

  async fetchJobsForCompany(slug: string): Promise<RawExternalJob[]> {
    const url = `${this.BASE_URL}/${slug}?includeCompensation=true`;
    const { data } = await axios.get(url, { timeout: 15000 });

    if (!data?.jobs || !Array.isArray(data.jobs)) {
      return [];
    }

    return data.jobs
      .filter((job: any) => job.isListed !== false)
      .map((job: any) => this.mapJob(job, slug));
  }

  private mapJob(job: any, slug: string): RawExternalJob {
    const otherLocations = (job.secondaryLocations || []).map((place: any) => place.location);
    const locationRaw = [job.location, ...otherLocations].filter(Boolean).join('; ');
    const address = job.address?.postalAddress || {};
    // Ashby also sets isRemote on hybrid jobs, so its own workplace type goes first.
    const workplaceType =
      job.workplaceType || (job.isRemote ? 'Remote' : workplaceFromText(job.location));
    const pay = (job.compensation?.summaryComponents || []).find(
      (part: any) => part.compensationType === 'Salary' && (part.minValue || part.maxValue),
    );

    return {
      sourceId: job.id,
      title: job.title || 'Untitled',
      companyName: slug,
      companySlug: slug,
      locationRaw,
      city: address.addressLocality || undefined,
      state: address.addressRegion || undefined,
      country: address.addressCountry || undefined,
      isRemote: workplaceType === 'Remote',
      workplaceType,
      descriptionHtml: job.descriptionHtml || '',
      descriptionPlain: job.descriptionPlain || '',
      salaryMin: pay?.minValue || undefined,
      salaryMax: pay?.maxValue || undefined,
      salaryCurrency: pay?.currencyCode || undefined,
      salaryPeriod: pay?.interval,
      salaryRaw: job.compensation?.scrapeableCompensationSalarySummary || undefined,
      employmentType: job.employmentType || undefined,
      department: job.department || undefined,
      team: job.team || undefined,
      applyUrl: job.applyUrl || job.jobUrl || `https://jobs.ashbyhq.com/${slug}/${job.id}`,
      postedAt: job.publishedAt || undefined,
      tags: [job.department, job.team].filter(Boolean) as string[],
    };
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

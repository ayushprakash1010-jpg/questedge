import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { IJobSourceConnector, RawExternalJob, SourceFetchResult } from './connector.interface';
import { workplaceFromText } from '../services/job-location.util';

@Injectable()
export class LeverConnector implements IJobSourceConnector {
  private readonly logger = new Logger(LeverConnector.name);
  readonly sourceName = 'lever';
  readonly sourceType = 'ats_board' as const;

  private readonly BASE_URL = 'https://api.lever.co/v0/postings';

  async fetchJobs(slugs: string[]): Promise<SourceFetchResult> {
    const allJobs: RawExternalJob[] = [];
    const errors: string[] = [];

    for (const slug of slugs) {
      try {
        const jobs = await this.fetchJobsForCompany(slug);
        allJobs.push(...jobs);
        await this.delay(500);
      } catch (err: any) {
        const msg = `Lever [${slug}]: ${err.message}`;
        this.logger.warn(msg);
        errors.push(msg);
      }
    }

    return { jobs: allJobs, totalFetched: allJobs.length, errors };
  }

  async fetchJobsForCompany(slug: string): Promise<RawExternalJob[]> {
    const url = `${this.BASE_URL}/${slug}?mode=json`;
    const { data } = await axios.get(url, { timeout: 15000 });

    if (!Array.isArray(data)) {
      return [];
    }

    return data.map((job: any) => this.mapJob(job, slug));
  }

  private mapJob(job: any, slug: string): RawExternalJob {
    const { location, allLocations, commitment = '' } = job.categories || {};
    const locationRaw = (allLocations?.length ? allLocations : [location]).filter(Boolean).join('; ');
    const workplaceType = ['remote', 'hybrid', 'onsite'].includes(job.workplaceType)
      ? job.workplaceType
      : workplaceFromText(`${locationRaw} ${commitment}`);
    const pay = job.salaryRange || {};

    return {
      sourceId: job.id,
      title: job.text || 'Untitled',
      companyName: slug,
      companySlug: slug,
      locationRaw,
      country: job.country || undefined,
      isRemote: /remote/i.test(workplaceType),
      workplaceType,
      descriptionHtml: this.buildDescription(job),
      // Lever sends 0 when an employer leaves the pay empty.
      salaryMin: pay.min || undefined,
      salaryMax: pay.max || undefined,
      salaryCurrency: pay.min || pay.max ? pay.currency : undefined,
      salaryPeriod: pay.interval,
      department: job.categories?.department || job.categories?.team || undefined,
      team: job.categories?.team || undefined,
      employmentType: this.mapCommitment(commitment),
      applyUrl: job.applyUrl || job.hostedUrl || `https://jobs.lever.co/${slug}/${job.id}`,
      postedAt: job.createdAt ? new Date(job.createdAt).toISOString() : undefined,
      tags: [job.categories?.department, job.categories?.team, job.categories?.commitment]
        .filter(Boolean) as string[],
    };
  }

  /** Requirements and duties come in separate lists, not in the description itself. */
  private buildDescription(job: any): string {
    const lists = (job.lists || []).map((list: any) => {
      const heading = String(list.text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
      return `<h3>${heading}</h3><ul>${list.content || ''}</ul>`;
    });
    return [job.description || job.descriptionPlain, ...lists, job.additional]
      .filter(Boolean)
      .join('\n');
  }

  private mapCommitment(commitment: string): string | undefined {
    const lower = (commitment || '').toLowerCase();
    // "On-roll" is the usual Indian wording for permanent staff.
    if (/full|permanent|on-?roll/.test(lower)) return 'FullTime';
    if (lower.includes('part')) return 'PartTime';
    if (/contract|freelance|consultant/.test(lower)) return 'Contract';
    if (lower.includes('intern')) return 'Internship';
    return undefined;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

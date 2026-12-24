import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { IJobSourceConnector, RawExternalJob, SourceFetchResult } from './connector.interface';

/**
 * Signs of UTF-8 text that was read as Latin-1: "’" arrives as "â" and two control characters, and a
 * hard space as "Â" and a hard space. Correct text does not contain these pairs.
 */
const MISREAD =
  /\u00c2[\u0080-\u00bf]|\u00c3[\u0080-\u009f\u00a1-\u00bf]|[\u00c4-\u00df][\u0080-\u009f]|[\u00e0-\u00ef](?:[\u0080-\u009f][\u0080-\u00bf]|[\u00a0-\u00bf][\u0080-\u009f])|[\u00f0-\u00f4][\u0080-\u00bf]{3}/g;

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Reads the text as UTF-8, or returns undefined when that is not possible. */
function readAsUtf8(text: string): string | undefined {
  if (/[^\u0000-\u00ff]/.test(text)) return undefined;
  try {
    return utf8.decode(Buffer.from(text, 'latin1'));
  } catch {
    return undefined;
  }
}

/**
 * Remote OK's feed encodes most special characters twice. A text without a clear sign of that is
 * never changed. If the text also holds correct characters, only the broken ones are repaired.
 */
function repairText(text: string): string {
  if (text.search(MISREAD) === -1) return text;
  return readAsUtf8(text) ?? text.replace(MISREAD, (broken) => readAsUtf8(broken) ?? broken);
}

@Injectable()
export class RemoteOKConnector implements IJobSourceConnector {
  private readonly logger = new Logger(RemoteOKConnector.name);
  readonly sourceName = 'remoteok';
  readonly sourceType = 'remote_board' as const;

  private readonly BASE_URL = 'https://remoteok.com/api';

  async fetchJobs(): Promise<SourceFetchResult> {
    const allJobs: RawExternalJob[] = [];
    const errors: string[] = [];

    try {
      const { data } = await axios.get(this.BASE_URL, {
        headers: {
          'User-Agent':
            'QuestEdge/1.0 (https://questedge.in; job-aggregation)',
        },
        timeout: 15000,
      });

      if (!Array.isArray(data)) {
        errors.push('RemoteOK: Unexpected response format');
        return { jobs: allJobs, totalFetched: 0, errors };
      }

      // First element is a legal notice, skip it
      for (let i = 1; i < data.length; i++) {
        const job = data[i];
        if (job && job.position) {
          allJobs.push(this.mapJob(job));
        }
      }
    } catch (err: any) {
      const msg = `RemoteOK: ${err.message}`;
      this.logger.warn(msg);
      errors.push(msg);
    }

    return { jobs: allJobs, totalFetched: allJobs.length, errors };
  }

  async fetchJobsForCompany(): Promise<RawExternalJob[]> {
    const result = await this.fetchJobs();
    return result.jobs;
  }

  private mapJob(job: any): RawExternalJob {
    const repair = (value: unknown) => (typeof value === 'string' ? repairText(value) : '');
    const tags = Array.isArray(job.tags) ? job.tags.map(repair).filter(Boolean) : [];

    return {
      sourceId: String(job.id || job.slug),
      title: repair(job.position) || 'Untitled',
      companyName: repair(job.company) || 'Unknown',
      companyLogoUrl: job.company_logo || job.logo || undefined,
      locationRaw: repair(job.location) || 'Worldwide',
      isRemote: true,
      workplaceType: 'Remote',
      // RemoteOK ends every text with "Please mention the word **X** and tag RMT…". The word and tag
      // change with each request, and the tag holds our server's address, so neither is stored.
      descriptionHtml: repair(job.description).replace(
        /(?:<br\s*\/?>\s*)*Please mention the word \*\*[\s\S]*$/i,
        '',
      ),
      salaryMin: job.salary_min ? Number(job.salary_min) : undefined,
      salaryMax: job.salary_max ? Number(job.salary_max) : undefined,
      salaryCurrency: 'USD',
      salaryPeriod: 'YEAR',
      tags,
      applyUrl: job.apply_url || job.url || '',
      postedAt: job.date ? new Date(job.date).toISOString() : undefined,
    };
  }
}


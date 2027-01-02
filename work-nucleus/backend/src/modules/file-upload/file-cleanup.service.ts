import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { reportJobFailure } from '../../common/monitoring/sentry';
import { JobQueueService } from '../job-queue/job-queue.service';
import { FileUploadService } from './file-upload.service';

const QUEUE = 'files.delete';
/** Tries for about two weeks: 5 minutes, 10, 20 and so on, up to a day apart. */
const RETRIES = {
  retryLimit: 20,
  retryDelay: 5 * 60,
  retryBackoff: true,
  retryDelayMax: 24 * 60 * 60,
  // Older file names can hold a person's name, so a finished job is not kept
  deleteAfterSeconds: 60 * 60,
};

export interface FilesToDelete {
  keys: string[];
  /** Folders to empty, which also catches earlier versions no record points to. */
  folders: string[];
  /** Files in those folders that something else still uses. */
  keep: string[];
}

type DeleteJob = { keys: string[] } | { folder: string; keep: string[] };

@Injectable()
export class FileCleanupService implements OnModuleInit {
  private readonly logger = new Logger(FileCleanupService.name);

  constructor(
    private readonly files: FileUploadService,
    private readonly queue: JobQueueService,
  ) {}

  async onModuleInit() {
    await this.queue.ensureQueue(QUEUE);
    await this.queue.registerWorker<DeleteJob>(QUEUE, async (jobs) => {
      for (const job of jobs) await this.run(job.data);
    });
  }

  /**
   * Deletes the files from a saved job, so they still go if storage is down right now. Call it
   * after the records are saved: a file must never disappear before its record does.
   */
  async deleteFiles({ keys, folders, keep }: FilesToDelete): Promise<void> {
    const jobs: DeleteJob[] = [
      ...(keys.length > 0 ? [{ keys }] : []),
      // Apart from the keys, because listing a folder needs a storage permission deleting doesn't
      ...folders.map((folder) => ({ folder, keep })),
    ];
    for (const job of jobs) {
      try {
        await this.queue.enqueue(QUEUE, job, RETRIES);
      } catch (err: any) {
        this.logger.warn(`Could not queue a file deletion, deleting now: ${err?.message || err}`);
        await this.run(job).catch((error: any) => {
          this.logger.error(`A file deletion failed and was not queued: ${error?.message || error}`);
          reportJobFailure(QUEUE, error);
        });
      }
    }
  }

  private async run(job: DeleteJob): Promise<void> {
    if ('folder' in job) return this.files.removeFolder(job.folder, job.keep);
    for (const key of job.keys) await this.files.removeFile(key);
  }
}

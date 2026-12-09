import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PgBoss } from 'pg-boss';
import type { SendOptions, WorkOptions, ScheduleOptions, Job } from 'pg-boss';

const DEFAULT_WORKER_POLLING_INTERVAL_SECONDS = 60;

@Injectable()
export class JobQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobQueueService.name);
  public boss: PgBoss;
  private startPromise: Promise<PgBoss> | null = null;

  constructor(private readonly config: ConfigService) {
    const connectionString = this.config.get<string>('DATABASE_URL')!;
    this.boss = new PgBoss({
      connectionString,
      persistWarnings: true,
      max: 3,
      superviseIntervalSeconds: 300,
      monitorIntervalSeconds: 300,
      queueCacheIntervalSeconds: 300,
      bamIntervalSeconds: 300,
      cronMonitorIntervalSeconds: 45,
      cronWorkerIntervalSeconds: 45,
      clockMonitorIntervalSeconds: 600,
    });
  }

  private async ensureStarted(): Promise<PgBoss> {
    if (!this.startPromise) {
      this.boss.on('error', (error: Error) => {
        this.logger.error(`pg-boss error: ${error.message}`, error.stack);
      });

      this.startPromise = this.boss.start().then((boss) => {
        this.logger.log('pg-boss started');
        return boss;
      });
    }
    return this.startPromise;
  }

  async onModuleInit() {
    await this.ensureStarted();
  }

  async onModuleDestroy() {
    await this.boss.stop({ graceful: true, timeout: 10000 });
    this.logger.log('pg-boss stopped');
  }

  /**
   * Create a queue if it doesn't already exist. Idempotent.
   */
  async ensureQueue(name: string) {
    await this.ensureStarted();
    try {
      const existing = await this.boss.getQueue(name);
      if (!existing) {
        await this.boss.createQueue(name);
        this.logger.log(`Created queue "${name}"`);
      }
    } catch (err: any) {
      this.logger.warn(`Failed to ensure queue "${name}": ${err.message}`);
    }
  }

  async scheduleCron(
    name: string,
    cron: string,
    data?: object,
    options?: ScheduleOptions,
  ) {
    await this.ensureStarted();
    try {
      await this.boss.schedule(name, cron, data ?? {}, options);
      this.logger.log(`Scheduled cron "${name}" with expression "${cron}"`);
    } catch (err: any) {
      this.logger.warn(`Failed to schedule cron "${name}": ${err.message}`);
    }
  }

  async enqueue(name: string, data: object, options?: SendOptions) {
    await this.ensureStarted();
    const jobId = await this.boss.send(name, data, options);
    this.logger.log(`Enqueued job "${name}" → ${jobId}`);
    return jobId;
  }

  /**
   * Register a worker. The handler receives a batch of jobs (default batchSize=1).
   */
  async registerWorker<T = any>(
    name: string,
    handler: (job: Job<T>[]) => Promise<void>,
    options?: WorkOptions,
  ) {
    await this.ensureStarted();
    try {
      const workerOptions: WorkOptions = {
        pollingIntervalSeconds: DEFAULT_WORKER_POLLING_INTERVAL_SECONDS,
        ...options,
      };
      await this.boss.work<T>(name, workerOptions, handler);
      this.logger.log(`Worker registered for "${name}"`);
    } catch (err: any) {
      this.logger.warn(`Failed to register worker "${name}": ${err.message}`);
    }
  }
}

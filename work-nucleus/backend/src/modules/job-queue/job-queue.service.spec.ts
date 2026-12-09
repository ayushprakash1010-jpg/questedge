const mockBossInstance = {
  on: jest.fn(),
  start: jest.fn().mockResolvedValue(undefined),
  stop: jest.fn().mockResolvedValue(undefined),
  getQueue: jest.fn().mockResolvedValue(null),
  createQueue: jest.fn().mockResolvedValue(undefined),
  schedule: jest.fn().mockResolvedValue(undefined),
  send: jest.fn().mockResolvedValue('job-1'),
  work: jest.fn().mockResolvedValue('worker-1'),
};

const mockPgBossConstructor = jest.fn(() => {
  mockBossInstance.start.mockResolvedValue(mockBossInstance);
  return mockBossInstance;
});

jest.mock('pg-boss', () => ({
  PgBoss: mockPgBossConstructor,
}));

import { JobQueueService } from './job-queue.service';

describe('JobQueueService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('configures PgBoss with conservative pool size and reduced background intervals', () => {
    const config = {
      get: jest.fn(() => 'postgres://user:pass@localhost:5432/db'),
    };
    new JobQueueService(config as any);

    expect(mockPgBossConstructor).toHaveBeenCalledWith(
      expect.objectContaining({
        max: 3,
        superviseIntervalSeconds: 300,
        monitorIntervalSeconds: 300,
        queueCacheIntervalSeconds: 300,
        bamIntervalSeconds: 300,
        cronMonitorIntervalSeconds: 45,
        cronWorkerIntervalSeconds: 45,
        clockMonitorIntervalSeconds: 600,
      }),
    );
  });

  it('applies default 60s pollingIntervalSeconds when options are omitted', async () => {
    const config = {
      get: jest.fn(() => 'postgres://user:pass@localhost:5432/db'),
    };
    const service = new JobQueueService(config as any);
    const handler = jest.fn();

    await service.registerWorker('daily-cron-queue', handler);

    expect(mockBossInstance.work).toHaveBeenCalledWith(
      'daily-cron-queue',
      expect.objectContaining({ pollingIntervalSeconds: 60 }),
      handler,
    );
  });

  it('respects explicit pollingIntervalSeconds and concurrency overrides', async () => {
    const config = {
      get: jest.fn(() => 'postgres://user:pass@localhost:5432/db'),
    };
    const service = new JobQueueService(config as any);
    const handler = jest.fn();

    await service.registerWorker('interactive-queue', handler, {
      pollingIntervalSeconds: 15,
      localConcurrency: 2,
    });

    expect(mockBossInstance.work).toHaveBeenCalledWith(
      'interactive-queue',
      expect.objectContaining({
        pollingIntervalSeconds: 15,
        localConcurrency: 2,
      }),
      handler,
    );
  });
});

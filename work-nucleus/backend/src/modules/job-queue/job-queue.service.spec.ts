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

const mockReport = jest.fn();
jest.mock('../../common/monitoring/sentry', () => ({
  reportJobFailure: (...args: unknown[]) => mockReport(...args),
}));

import { Logger } from '@nestjs/common';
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
      expect.any(Function),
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
      expect.any(Function),
    );
  });

  describe('error reports', () => {
    const start = () =>
      new JobQueueService({ get: () => 'postgres://user:pass@localhost:5432/db' } as any);
    const failure = new Error('Vendor is down');
    const data = { candidateName: 'Asha Rao' };

    const runJob = async (handler: jest.Mock, retryCount: number, retryLimit = 2) => {
      await start().registerWorker('bgv.start', handler);
      const work = mockBossInstance.work.mock.calls[0] as unknown as [
        string,
        object,
        (jobs: object[]) => Promise<void>,
      ];
      return work[2]([{ id: 'job-1', data, retryCount, retryLimit }]);
    };

    beforeEach(() => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => jest.restoreAllMocks());

    it('hands the jobs to the handler and reports nothing when it works', async () => {
      const handler = jest.fn().mockResolvedValue(undefined);
      await runJob(handler, 0);
      expect(handler).toHaveBeenCalledWith([expect.objectContaining({ data })]);
      expect(mockReport).not.toHaveBeenCalled();
    });

    it.each([0, 1])('stays quiet while tries are left (retry %i of 2)', async (retryCount) => {
      // pg-boss must still see the error, or it would not try again
      await expect(runJob(jest.fn().mockRejectedValue(failure), retryCount)).rejects.toBe(failure);
      expect(mockReport).not.toHaveBeenCalled();
    });

    it.each([
      [2, 2],
      [0, 0],
    ])('reports the queue and the error on the last try (%i of %i)', async (count, limit) => {
      await expect(runJob(jest.fn().mockRejectedValue(failure), count, limit)).rejects.toBe(
        failure,
      );
      expect(mockReport.mock.calls).toEqual([['bgv.start', failure]]);
    });

    it('reports a worker that could not start', async () => {
      mockBossInstance.work.mockRejectedValueOnce(failure);
      await start().registerWorker('bgv.poll', jest.fn());
      expect(mockReport.mock.calls).toEqual([['bgv.poll', failure]]);
    });

    it('reports errors of pg-boss itself, with the queue when there is one', async () => {
      await start().onModuleInit();
      const onError = mockBossInstance.on.mock.calls.find(([name]) => name === 'error')![1];
      const workerError = { message: 'Connection lost', queue: 'bgv.poll' };
      onError(workerError);
      onError(failure);
      expect(mockReport.mock.calls).toEqual([
        ['bgv.poll', workerError],
        ['pg-boss', failure],
      ]);
    });
  });
});

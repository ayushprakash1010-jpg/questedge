import { ExternalJobsSyncWorker } from './sync.worker';

describe('ExternalJobsSyncWorker', () => {
  it('registers twice-daily sync defaults and 60s worker polling when enabled', async () => {
    const queue = {
      ensureQueue: jest.fn().mockResolvedValue(undefined),
      scheduleCron: jest.fn().mockResolvedValue(undefined),
      registerWorker: jest.fn().mockResolvedValue(undefined),
    };
    const aggregation = {};
    const matchPrecompute = {};
    const config = {
      get: jest.fn((key: string, defaultVal?: string) =>
        key === 'FEATURE_EXTERNAL_JOBS' ? 'true' : defaultVal,
      ),
    };
    const prisma = {
      externalJob: {
        count: jest.fn().mockResolvedValue(10),
      },
    };

    const worker = new ExternalJobsSyncWorker(
      queue as any,
      aggregation as any,
      matchPrecompute as any,
      config as any,
      prisma as any,
    );

    await worker.onModuleInit();

    expect(queue.scheduleCron).toHaveBeenCalledWith(
      'external-jobs-ats-sync',
      '0 */12 * * *',
    );
    expect(queue.scheduleCron).toHaveBeenCalledWith(
      'external-jobs-remote-sync',
      '0 */12 * * *',
    );
    expect(queue.scheduleCron).toHaveBeenCalledWith(
      'external-jobs-url-verify',
      '0 */6 * * *',
    );
    expect(queue.scheduleCron).toHaveBeenCalledWith(
      'external-jobs-match-compute',
      '30 */12 * * *',
    );

    for (const call of queue.registerWorker.mock.calls) {
      expect(call[2]).toEqual({ pollingIntervalSeconds: 60 });
    }
  });

  it('cleans up closed jobs every night, even when the expiry check fails', async () => {
    const aggregation = {
      markExpiredJobs: jest.fn().mockRejectedValue(new Error('timeout')),
      purgeClosedJobs: jest.fn().mockResolvedValue(4),
    };
    const worker = new ExternalJobsSyncWorker(
      {} as any,
      aggregation as any,
      {} as any,
      { get: jest.fn() } as any,
      {} as any,
    );
    await expect(worker.handleExpiryCheck()).resolves.toBeUndefined();
    expect(aggregation.purgeClosedJobs).toHaveBeenCalledTimes(1);
  });
});

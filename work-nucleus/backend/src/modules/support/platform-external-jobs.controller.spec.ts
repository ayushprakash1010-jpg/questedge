import { HIDDEN_BY_ADMIN } from '../external-jobs/services/aggregation.service';
import { PlatformExternalJobsController } from './platform-external-jobs.controller';

describe('PlatformExternalJobsController.toggleActive()', () => {
  const update = jest.fn(async ({ data }: any) => ({ id: 'job-1', ...data }));
  const toggle = (isActive: boolean) => {
    const prisma = {
      externalJob: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'job-1', isActive }), update },
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      organization: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const controller = new PlatformExternalJobsController(
      prisma as any,
      { log: jest.fn() } as any,
      {} as any,
      {} as any,
    );
    return controller.toggleActive('job-1', {} as any, {});
  };

  it('marks a job that an admin hides, so the sync leaves it hidden', async () => {
    const { job } = await toggle(true);
    expect(job).toMatchObject({ isActive: false, applyType: HIDDEN_BY_ADMIN });
  });

  it('removes the mark when the admin shows the job again', async () => {
    const { job } = await toggle(false);
    expect(job).toMatchObject({ isActive: true, applyType: 'redirect' });
  });
});

describe('PlatformExternalJobsController lists', () => {
  const boards = [{ id: 'b1', sourceName: 'greenhouse', companySlug: 'acme', errorMessage: 'HTTP 404' }];
  const prisma = {
    externalJob: {
      count: jest.fn().mockResolvedValue(0),
      groupBy: jest.fn().mockResolvedValue([]),
      findMany: jest.fn().mockResolvedValue([]),
    },
    jobSourceConfig: {
      count: jest.fn().mockResolvedValue(140),
      findMany: jest.fn().mockResolvedValue(boards),
    },
  };
  const controller = new PlatformExternalJobsController(
    prisma as any,
    {} as any,
    { getCircuitBreakerStatus: () => ({}) } as any,
    { getManualSyncStatus: () => ({ status: 'idle' }) } as any,
  );

  it('returns the saved problems of the boards that are switched on', async () => {
    const stats = await controller.getStats();
    expect(stats.boardErrors).toEqual({ total: 140, boards });
    // Careerjet is no longer synced, so its last error would never go away.
    const where = {
      isActive: true,
      errorMessage: { not: null },
      sourceName: { notIn: ['careerjet'] },
    };
    expect(prisma.jobSourceConfig.count).toHaveBeenCalledWith({ where });
    expect(prisma.jobSourceConfig.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where, take: 100 }),
    );
  });

  it.each([
    [undefined, undefined, 0, 20],
    ['3', '20', 40, 20],
    ['0', '999999', 0, 100],
    ['x', '-5', 0, 1],
  ])('page %s with %s jobs skips %i and takes %i', async (page, limit, skip, take) => {
    await controller.listJobs(page, limit);
    expect(prisma.externalJob.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ skip, take }));
  });
});

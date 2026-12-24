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

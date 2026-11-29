import { AnalyticsService } from './analytics.service';

describe('AnalyticsService', () => {
  it('always combines orgScope with hiringPlanId in getPipelineFunnel and avoids hardcoded avgDays on fallback stages', async () => {
    const mockPrisma: any = {
      pipelineStage: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      referral: {
        findMany: jest.fn().mockResolvedValue([
          { status: 'CANDIDATE_ACCEPTED' },
          { status: 'REJECTED' },
        ]),
      },
    };
    const mockConfig: any = { get: jest.fn() };
    const service = new AnalyticsService(mockPrisma, mockConfig);

    const funnel = await service.getPipelineFunnel(
      'org-tenant-a',
      'foreign-or-scoped-plan',
      {
        includeHiringPlans: true,
        fresh: true,
      },
    );

    expect(mockPrisma.pipelineStage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [{ hiringPlan: { orgId: 'org-tenant-a' } }, { hiringPlanId: 'foreign-or-scoped-plan' }],
        },
      }),
    );
    expect(mockPrisma.referral.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          mandate: { orgId: 'org-tenant-a' },
        }),
      }),
    );
    expect(funnel.length).toBeGreaterThan(0);
    for (const stage of funnel) {
      expect(stage.avgDays).toBe(0);
    }
  });
});

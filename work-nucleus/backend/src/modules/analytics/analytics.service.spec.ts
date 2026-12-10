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

  it('merges duplicate stage names across multiple mandates into unified funnel stages', async () => {
    const countMock = jest.fn(({ where }) => {
      const ids: string[] = Array.isArray(where.stageId?.in)
        ? where.stageId.in
        : [where.stageId];

      if (ids.includes('s1-m1') && ids.includes('s1-m2') && ids.includes('s1-m3')) {
        if (where.outcome === 'PASSED') return Promise.resolve(2);
        if (where.outcome === 'REJECTED') return Promise.resolve(1);
        return Promise.resolve(4);
      }
      if (ids.includes('s2-m1') && ids.includes('s2-m2')) {
        if (where.outcome === 'PASSED') return Promise.resolve(1);
        if (where.outcome === 'REJECTED') return Promise.resolve(0);
        return Promise.resolve(2);
      }
      return Promise.resolve(0);
    });

    const historyFindManyMock = jest.fn(({ where }) => {
      const ids: string[] = Array.isArray(where.stageId?.in)
        ? where.stageId.in
        : [where.stageId];

      if (ids.includes('s1-m1')) {
        return Promise.resolve([
          {
            enteredAt: new Date('2026-12-01T00:00:00Z'),
            exitedAt: new Date('2026-12-03T00:00:00Z'),
          },
          {
            enteredAt: new Date('2026-12-02T00:00:00Z'),
            exitedAt: new Date('2026-12-06T00:00:00Z'),
          },
        ]);
      }
      return Promise.resolve([]);
    });

    const mockPrisma: any = {
      pipelineStage: {
        findMany: jest.fn().mockResolvedValue([
          { id: 's1-m1', name: 'Sourced', stageType: 'SCREENING', stageOrder: 1 },
          { id: 's1-m2', name: 'sourced ', stageType: 'SCREENING', stageOrder: 1 },
          { id: 's1-m3', name: 'Sourced', stageType: 'SCREENING', stageOrder: 1 },
          { id: 's2-m1', name: 'Screening', stageType: 'SCREENING', stageOrder: 2 },
          { id: 's2-m2', name: 'Screening', stageType: 'SCREENING', stageOrder: 2 },
          { id: 's3-m1', name: 'Offer / Hired', stageType: 'OFFER', stageOrder: 5 },
        ]),
      },
      candidateStageHistory: {
        count: countMock,
        findMany: historyFindManyMock,
      },
    };

    const service = new AnalyticsService(mockPrisma, { get: jest.fn() } as any);
    const funnel = await service.getPipelineFunnel('org-growyt', undefined, {
      fresh: true,
    });

    expect(funnel.map((s) => s.name)).toEqual([
      'Sourced',
      'Screening',
      'Offer / Hired',
    ]);
    expect(funnel[0]).toMatchObject({
      name: 'Sourced',
      stageOrder: 1,
      entered: 4,
      passed: 2,
      rejected: 1,
      passThroughRate: 50,
      avgDays: 3,
    });
    expect(funnel[1]).toMatchObject({
      name: 'Screening',
      stageOrder: 2,
      entered: 2,
      passed: 1,
      rejected: 0,
      passThroughRate: 50,
      avgDays: 0,
    });
  });
});

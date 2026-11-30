import { SupportAnalyticsService } from './support-analytics.service';
import { SupportService } from './support.service';

describe('Org Health Auto-Computation (SupportService & SupportAnalyticsService)', () => {
  function buildPrisma() {
    return {
      organization: {
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
      },
      user: {
        count: jest.fn(),
      },
      hiringPlan: {
        count: jest.fn(),
        aggregate: jest.fn(),
      },
      supportTicket: {
        count: jest.fn(),
      },
      orgHealthMetric: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        upsert: jest.fn(),
        update: jest.fn(),
      },
    } as any;
  }

  it('auto-computes missing OrgHealthMetric records in SupportService.getOrganizations', async () => {
    const prisma = buildPrisma();
    const analyticsService = new SupportAnalyticsService(prisma);
    const supportService = new SupportService(prisma, analyticsService);

    prisma.organization.findMany
      .mockResolvedValueOnce([
        { id: 'org-1', name: 'Neon Tech', industry: 'Tech', createdAt: new Date(), _count: {} },
        { id: 'org-2', name: 'Roboto', industry: 'AI', createdAt: new Date(), _count: {} },
      ])
      .mockResolvedValueOnce([{ id: 'org-2' }]);
    prisma.organization.count.mockResolvedValue(2);
    prisma.orgHealthMetric.findMany.mockResolvedValue([
      { orgId: 'org-1', healthScore: 90, riskFlags: [] },
    ]);

    prisma.user.count.mockResolvedValue(2); // <3 active users => -10
    prisma.hiringPlan.count.mockResolvedValue(1);
    prisma.hiringPlan.aggregate.mockResolvedValue({
      _sum: { totalRoles: 4, filledRoles: 2 },
    });
    prisma.supportTicket.count.mockResolvedValue(0);
    prisma.orgHealthMetric.upsert.mockImplementation(async ({ create }: any) => ({
      id: 'metric-2',
      ...create,
    }));

    const result = await supportService.getOrganizations({ page: 1, limit: 20 });

    expect(prisma.organization.findMany).toHaveBeenNthCalledWith(2, {
      where: { id: { in: ['org-2'] } },
      select: { id: true },
    });
    expect(result.data[0].healthScore).toBe(90);
    expect(result.data[1].healthScore).toBe(90);
    expect(result.data[1].riskFlags).toEqual(['Low user count']);
  });

  it('gracefully keeps null healthScore if SupportAnalyticsService is not provided', async () => {
    const prisma = buildPrisma();
    const supportService = new SupportService(prisma);

    prisma.organization.findMany.mockResolvedValue([
      { id: 'org-1', name: 'Neon Tech', industry: 'Tech', createdAt: new Date(), _count: {} },
    ]);
    prisma.organization.count.mockResolvedValue(1);
    prisma.orgHealthMetric.findMany.mockResolvedValue([]);

    const result = await supportService.getOrganizations({ page: 1, limit: 20 });
    expect(result.data[0].healthScore).toBeNull();
    expect(result.data[0].riskFlags).toEqual([]);
  });

  it('auto-computes missing org health in getAllOrgHealth and getOrganizationDetail', async () => {
    const prisma = buildPrisma();
    const analyticsService = new SupportAnalyticsService(prisma);
    const supportService = new SupportService(prisma, analyticsService);

    prisma.organization.findMany
      .mockResolvedValueOnce([{ id: 'org-1', name: 'Neon Tech', industry: 'Tech' }])
      .mockResolvedValueOnce([{ id: 'org-1' }]);
    prisma.orgHealthMetric.findMany.mockResolvedValue([]);
    prisma.user.count.mockResolvedValue(0); // -30
    prisma.hiringPlan.count.mockResolvedValue(0); // -20
    prisma.hiringPlan.aggregate.mockResolvedValue({ _sum: { totalRoles: 0, filledRoles: 0 } });
    prisma.supportTicket.count.mockResolvedValue(6); // -15
    prisma.orgHealthMetric.upsert.mockImplementation(async ({ create }: any) => ({
      id: 'metric-1',
      ...create,
    }));

    const healthList = await analyticsService.getAllOrgHealth();
    expect(healthList).toHaveLength(1);
    expect(healthList[0].health?.healthScore).toBe(35);
    expect(healthList[0].health?.riskFlags).toEqual([
      'No active users',
      'No active hiring plans',
      'High open ticket count',
    ]);

    prisma.organization.findUnique.mockResolvedValue({ id: 'org-1', name: 'Neon Tech' });
    prisma.organization.findMany.mockResolvedValueOnce([{ id: 'org-1' }]);
    prisma.orgHealthMetric.findFirst.mockResolvedValue(null);
    const detail = await supportService.getOrganizationDetail('org-1');
    expect(detail.latestHealth?.healthScore).toBe(35);
  });

  it('skips DB queries when computeOrgHealth is called with empty array', async () => {
    const prisma = buildPrisma();
    const analyticsService = new SupportAnalyticsService(prisma);

    const res = await analyticsService.computeOrgHealth([]);
    expect(res).toEqual({ computed: 0, results: [] });
    expect(prisma.organization.findMany).not.toHaveBeenCalled();
  });
});

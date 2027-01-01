const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

import { ReferralStatus } from '@prisma/client';
import { mockLlmProviders } from '../../../test/mocks/llm-providers';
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
    const funnel = await service.getPipelineFunnel('org-example', undefined, {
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

describe('AnalyticsService dashboard numbers', () => {
  const noon = (date: string) => new Date(`${date}T12:00:00Z`);
  /** How the Company dashboard asks while hiring plans are hidden. */
  const LIVE = { includeHiringPlans: false };

  const mandate = {
    orgId: 'org-1',
    status: 'ACTIVE',
    title: 'Backend Engineer',
    department: 'Engineering',
  };
  const hiringPlan = {
    orgId: 'org-1',
    notes: '[MANDATE_PIPELINE:mandate-1]',
    designation: 'Backend Engineer',
    department: 'Engineering',
    quarter: 4,
    year: 2026,
  };

  /** Enough of Prisma's filtering to run the service's real queries on a few rows. */
  const matches = (row: any, where: any): boolean =>
    Object.entries(where).every(([key, filter]: [string, any]) => {
      if (key === 'OR') return filter.some((one: any) => matches(row, one));
      if (key === 'AND') return filter.every((one: any) => matches(row, one));
      const value = row[key] ?? null;
      if (filter === null || typeof filter !== 'object')
        return value === filter;
      if ('is' in filter)
        return filter.is === null || value === null
          ? value === filter.is
          : matches(value, filter.is);
      if ('in' in filter) return filter.in.includes(value);
      if ('notIn' in filter) return !filter.notIn.includes(value);
      if ('not' in filter) return !matches({ value }, { value: filter.not });
      if ('gte' in filter) return value >= filter.gte;
      if ('startsWith' in filter)
        return Boolean(value?.startsWith(filter.startsWith));
      return value !== null && matches(value, filter);
    });

  const table = (rows: any[] = []) => ({
    count: jest.fn(
      async ({ where }: any) =>
        rows.filter((row) => matches(row, where)).length,
    ),
    findMany: jest.fn(async ({ where, orderBy, take }: any) => {
      const found = rows.filter((row) => matches(row, where));
      const [newestBy] = Object.keys(orderBy ?? {});
      if (newestBy) found.sort((a, b) => b[newestBy] - a[newestBy]);
      return found.slice(0, take);
    }),
    aggregate: jest.fn().mockResolvedValue({ _sum: {} }),
    groupBy: jest.fn().mockResolvedValue([]),
  });

  const company = (rows: {
    mandate?: any[];
    hiringPlan?: any[];
    referral?: any[];
    candidateApplication?: any[];
  }) =>
    new AnalyticsService(
      {
        mandate: table(rows.mandate),
        hiringPlan: table(rows.hiringPlan),
        referral: table(rows.referral),
        candidateApplication: table(rows.candidateApplication),
        rewardTracking: table(),
      } as any,
      { get: jest.fn() } as any,
    );

  beforeEach(() => {
    jest.useFakeTimers({ now: noon('2026-12-24') });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('time to hire', () => {
    const selected = (application: object) => ({
      referralId: null,
      status: 'SELECTED',
      mandate,
      hiringPlan,
      ...application,
    });

    /** One referred hire (20 days) and one direct hire (10 days). */
    const hires = {
      referral: [
        {
          id: 'ref-1',
          status: 'HIRED',
          mandate,
          createdAt: noon('2026-09-01'),
          reward: {
            eligibleAt: noon('2026-09-21'),
            hiredAt: noon('2026-11-10'), // the offer was accepted later
          },
          updatedAt: noon('2026-12-20'), // and the referral edited after that
        },
      ],
      candidateApplication: [
        selected({
          referralId: 'ref-1',
          appliedAt: noon('2026-09-10'),
          completedAt: noon('2026-11-10'),
        }),
        selected({
          appliedAt: noon('2026-11-01'),
          completedAt: noon('2026-11-11'),
        }),
      ],
    };

    it('counts a referred hire once, on its first recorded hire date, in the card and the chart', async () => {
      const service = company(hires);
      const { avgTimeToHire } = await service.getOverview('org-1', LIVE);
      const { byGroup, trend } = await service.getTimeToHire(
        'org-1',
        'quarter',
        LIVE,
      );

      expect(avgTimeToHire).toBe(15);
      expect(byGroup).toEqual([
        { group: 'Q4 2026', count: 1, avg: 10, median: 10, min: 10, max: 10 },
        { group: 'Q3 2026', count: 1, avg: 20, median: 20, min: 20, max: 20 },
      ]);
      expect(trend.filter(({ avgDays }) => avgDays > 0)).toEqual([
        { month: '2026-09', avgDays: 20 },
        { month: '2026-11', avgDays: 10 },
      ]);
    });

    it.each([
      ['role', 'Backend Engineer'],
      ['department', 'Engineering'],
    ] as const)('groups each hire once by %s', async (groupBy, group) => {
      const { byGroup } = await company(hires).getTimeToHire(
        'org-1',
        groupBy,
        LIVE,
      );

      expect(byGroup).toEqual([
        { group, count: 2, avg: 15, median: 20, min: 10, max: 20 },
      ]);
    });

    it('uses the application date when there is no reward, and leaves out hires with no date', async () => {
      const referral = {
        status: 'SELECTED',
        mandate,
        createdAt: noon('2026-12-01'),
        updatedAt: noon('2026-12-23'),
      };
      const service = company({
        referral: [
          { ...referral, id: 'ref-dated', reward: null },
          {
            ...referral,
            id: 'ref-undated',
            reward: { eligibleAt: null, hiredAt: null },
          },
        ],
        candidateApplication: [
          selected({
            referralId: 'ref-dated',
            appliedAt: noon('2026-12-03'),
            completedAt: noon('2026-12-06'),
          }),
        ],
      });
      const { avgTimeToHire } = await service.getOverview('org-1', LIVE);
      const { byGroup } = await service.getTimeToHire('org-1', 'role', LIVE);

      expect(avgTimeToHire).toBe(5);
      expect(byGroup).toEqual([expect.objectContaining({ count: 1, avg: 5 })]);
    });

    it('still counts a selected application whose referral was never marked hired', async () => {
      const { avgTimeToHire } = await company({
        referral: [
          {
            id: 'ref-1',
            status: 'INTERVIEW',
            mandate,
            createdAt: noon('2026-12-01'),
          },
        ],
        candidateApplication: [
          selected({
            referralId: 'ref-1',
            appliedAt: noon('2026-12-01'),
            completedAt: noon('2026-12-08'),
          }),
        ],
      }).getOverview('org-1', LIVE);

      expect(avgTimeToHire).toBe(7);
    });
  });

  describe('pending reviews', () => {
    const referral = (status: string, row: object = {}) => ({
      id: `ref-${status}`,
      status,
      mandateId: 'mandate-1',
      mandate,
      candidateProfile: { name: 'Ravi Nair', currentDesignation: 'SRE' },
      createdAt: noon('2026-12-01'),
      updatedAt: noon('2026-12-01'),
      ...row,
    });
    const applicant = (stageType: string | null, row: object = {}) => ({
      status: 'ACTIVE',
      referralId: null,
      mandateId: 'mandate-1',
      mandate,
      hiringPlan,
      currentStageId: stageType ? 'stage-1' : null,
      currentStage: stageType ? { stageType } : null,
      stageEnteredAt: noon('2026-12-01'),
      candidate: { name: 'Asha Rao', currentRole: 'QA Engineer' },
      ...row,
    });

    it('counts consented referrals and direct applicants nobody has reviewed yet', async () => {
      const service = company({
        referral: Object.values(ReferralStatus).map((status) =>
          referral(status),
        ),
        candidateApplication: [
          // Waiting: Sourced, Screening, and not placed in a stage yet
          applicant('SCREENING'),
          applicant('SCREENING'),
          applicant(null),
          // Already reviewed: Shortlisted, Interview and Offer
          applicant('TECHNICAL'),
          applicant('HR'),
          applicant('OFFER'),
          // No longer active
          ...['SELECTED', 'REJECTED', 'ON_HOLD', 'WITHDRAWN'].map((status) =>
            applicant('SCREENING', { status }),
          ),
          // Counted by the referral, or another company's
          applicant('SCREENING', { referralId: 'ref-UNDER_REVIEW' }),
          applicant('SCREENING', {
            mandate: { orgId: 'org-2' },
            hiringPlan: { orgId: 'org-2' },
          }),
        ],
      });
      const overview = await service.getOverview('org-1', LIVE);

      // CANDIDATE_ACCEPTED, ACTIVATED and UNDER_REVIEW, plus the three waiting applicants
      expect(overview.pendingReferrals).toBe(6);
      // "In pipeline" also has people waiting for consent, shortlisted or in interviews
      expect(overview.pipelineCandidates).toBe(13);

      // The sidebar badge doesn't exclude hiring plans, and must show the same number
      const sidebar = await service.getOverview('org-1');
      expect(sidebar.pendingReferrals).toBe(6);
    });

    it('leaves out people on filled and closed mandates, but not on paused ones', async () => {
      const statuses = ['PAUSED', 'FILLED', 'CLOSED'];
      const service = company({
        referral: statuses.map((status) =>
          referral('ACTIVATED', {
            id: `ref-${status}`,
            mandate: { ...mandate, status },
          }),
        ),
        candidateApplication: statuses.map((status) =>
          applicant('SCREENING', {
            id: `app-${status}`,
            mandate: { ...mandate, status },
          }),
        ),
      });
      const overview = await service.getOverview('org-1', LIVE);
      const sidebar = await service.getOverview('org-1');

      expect(overview.pendingReferrals).toBe(2);
      expect(sidebar.pendingReferrals).toBe(2);
      expect(overview.recentPendingReferrals.map(({ id }) => id)).toEqual([
        'ref-PAUSED',
        'app-PAUSED',
      ]);
    });

    it('lists direct applicants with referred candidates, newest first, up to five', async () => {
      const { recentPendingReferrals } = await company({
        referral: [
          referral('ACTIVATED', { id: 'ref-1', updatedAt: noon('2026-12-20') }),
          referral('UNDER_REVIEW', {
            id: 'ref-2',
            updatedAt: noon('2026-12-18'),
          }),
          referral('PENDING_CONSENT', {
            id: 'ref-3',
            updatedAt: noon('2026-12-23'),
          }),
        ],
        candidateApplication: ['21', '19', '17', '15'].map((day) =>
          applicant('SCREENING', {
            id: `app-${day}`,
            stageEnteredAt: noon(`2026-12-${day}`),
          }),
        ),
      }).getOverview('org-1', LIVE);

      expect(recentPendingReferrals.map(({ id }) => id)).toEqual([
        'app-21',
        'ref-1',
        'app-19',
        'ref-2',
        'app-17',
      ]);
      // The same fields the dashboard reads from a referral
      expect(recentPendingReferrals[0]).toMatchObject({
        mandateId: 'mandate-1',
        candidateProfile: {
          name: 'Asha Rao',
          currentDesignation: 'QA Engineer',
        },
        mandate: { title: 'Backend Engineer' },
      });
    });
  });

  it('counts every reward, but adds up only one currency at a time', async () => {
    const service = company({ mandate: [{ ...mandate, id: 'mandate-1' }] });
    const reward = (status: string, currency: string, amount: number, count: number) => ({
      status,
      currency,
      _sum: { rewardAmount: amount },
      _count: { id: count },
    });
    (service as any).prisma.rewardTracking.groupBy.mockResolvedValue([
      reward('PAID', 'INR', 50000, 1),
      reward('PAID', 'USD', 900, 2),
      reward('POTENTIAL', 'INR', 20000, 1),
      reward('POTENTIAL', 'USD', 300, 1),
    ]);
    const kpis: any = await service.getOverview('org-1', LIVE);

    expect(kpis.rewardBreakdown).toMatchObject({
      PAID: { count: 3, total: 50000 },
      POTENTIAL: { count: 2, total: 20000 },
      APPROVED: { count: 0, total: 0 },
    });
    expect(kpis).toMatchObject({ rewardCommitments: 20000, avgRewardPerHire: 50000 });
    expect(kpis.rewardsByCurrency).toEqual([
      expect.objectContaining({ currency: 'INR', paid: 50000, potential: 20000 }),
      expect.objectContaining({ currency: 'USD', paid: 900, potential: 300, avgPerHire: 450 }),
    ]);
  });

  it('still knows mandates were published after the last active one closes', async () => {
    const overview = await company({
      mandate: ['DRAFT', 'PAUSED', 'FILLED', 'CLOSED'].map((status) => ({
        orgId: 'org-1',
        status,
      })),
    }).getOverview('org-1', LIVE);

    expect(overview).toMatchObject({ activeMandates: 0, publishedMandates: 3 });
  });

  describe('at the end of a month', () => {
    it.each(['2026-12-29', '2026-12-30', '2026-12-31'])(
      'charts every month once on %s',
      async (today) => {
        jest.setSystemTime(noon(today));
        const service = company({
          candidateApplication: [
            {
              status: 'SELECTED',
              mandate,
              hiringPlan,
              appliedAt: noon('2026-02-03'),
              completedAt: noon('2026-02-10'),
            },
          ],
        });
        const chart = await service.getTimeToHire('org-1', 'role', LIVE);
        const overview = await service.getOverview('org-1', LIVE);

        const months = Array.from(
          { length: 12 },
          (_, index) => `2026-${String(index + 1).padStart(2, '0')}`,
        );
        expect(chart.trend.map(({ month }) => month)).toEqual(months);
        expect(chart.trend[1]).toEqual({ month: '2026-02', avgDays: 7 });
        expect(overview.trend.map(({ month }) => month)).toEqual(
          months.slice(6),
        );
      },
    );

    it('counts plans created on the first day of the oldest month', async () => {
      jest.setSystemTime(noon('2026-08-31'));
      const { trend } = await company({
        hiringPlan: [{ orgId: 'org-1', createdAt: noon('2026-03-01') }],
      }).getOverview('org-1', LIVE);

      expect(trend[0]).toEqual({ month: '2026-03', count: 1 });
    });
  });
});

describe('AnalyticsService.generateInsights', () => {
  const ai = mockLlmProviders(mockGenerateContent);
  const interviewer = (id: string, name: string) => ({
    id,
    name,
    totalInterviews: 4,
    avgRating: 3.5,
    avgFeedbackTimeHours: 30,
    recommendations: { HIRE: 3 },
  });
  const team = [
    interviewer('user-id-1', 'Ishaan Iyer'),
    interviewer('user-id-2', 'Kiran "KK" Khan'),
  ];
  const plan = (title: string) => ({
    planId: 'plan-id-1',
    title,
    budgetMin: 1111111,
    budgetMax: 2222222,
    currency: 'INR',
    totalRoles: 2,
    filledRoles: 1,
    offersCount: 1,
    avgOfferCtc: 3333333,
    totalSpent: 3333333,
    remainingBudget: -5,
  });
  const insight = {
    title: 'Feedback is slow',
    description: 'INTERVIEWER_2 takes 30 hours, Interviewer_1 takes 30 hours.',
    severity: 'warning',
    category: 'interviewing',
    recommendation: 'Remind INTERVIEWER_2 and INTERVIEWER_99.',
  };

  /** Returns the insights that were saved. */
  const generate = async ({
    interviewers = team,
    plans = [plan('Platform')],
  } = {}) => {
    const create = jest.fn(async ({ data }: any) => ({
      insights: data.insights,
      generatedAt: new Date('2026-12-23T00:00:00Z'),
      user: { id: 'user-1', name: 'Admin' },
    }));
    const service = new AnalyticsService(
      {
        organization: {
          findFirst: jest.fn().mockResolvedValue({ name: 'Neon Tech' }),
        },
        dashboardInsight: { create },
      } as any,
      ai.config,
      ai.aiCost,
    );
    const metrics = {
      getOverview: {
        openRoles: 3,
        pipelineCandidates: 10,
        recentPendingReferrals: [{ candidate: 'Asha Rao' }],
        recentActivity: [{ title: 'Ravi Recruiter referred Asha Rao' }],
      },
      getPipelineFunnel: [{ name: 'Screening', entered: 10 }],
      getTimeToHire: {
        byGroup: [{ group: 'Engineering', avg: 20 }],
        trend: [{ month: 'Dec', avgDays: 20 }],
      },
      getCostTracking: plans,
      getInterviewerStats: interviewers,
      getSourceEffectiveness: [{ source: 'REFERRAL', candidates: 10 }],
    };
    for (const [method, value] of Object.entries(metrics)) {
      jest.spyOn(service, method as any).mockResolvedValue(value as never);
    }
    await service.generateInsights('org-1', 'user-1');
    return create.mock.calls[0][0].data.insights;
  };
  const groqMetrics = () =>
    JSON.parse(ai.groqPrompt().match(/Here is the data:\n(.*)/)![1]);

  it('gives Gemini the full metrics and saves its insights unchanged', async () => {
    ai.geminiReplies([insight]);

    await expect(generate()).resolves.toEqual([insight]);
    expect(ai.geminiPrompt()).toContain('Ishaan Iyer');
    expect(ai.groqCalls()).toBe(0);
  });

  it('gives Groq labels instead of names and no pay, then puts the names back', async () => {
    ai.groqReplies({ items: [insight] });
    const saved = await generate();

    expect(ai.groqPrompt()).not.toMatch(
      /Ishaan|Kiran|Asha|Ravi|user-id|plan-id|1111111|2222222|3333333/,
    );
    expect(groqMetrics()).toEqual({
      companyName: 'Neon Tech',
      overview: { openRoles: 3, pipelineCandidates: 10 },
      funnel: [{ name: 'Screening', entered: 10 }],
      sourceEffectiveness: [{ source: 'REFERRAL', candidates: 10 }],
      timeToHire: {
        trend: [{ month: 'Dec', avgDays: 20 }],
        byGroup: [{ group: 'Engineering', avg: 20 }],
      },
      cost: [
        {
          title: 'Platform',
          totalRoles: 2,
          filledRoles: 1,
          offersCount: 1,
          overBudget: true,
        },
      ],
      interviewerStats: [
        {
          interviewer: 'INTERVIEWER_1',
          totalInterviews: 4,
          avgRating: 3.5,
          avgFeedbackTimeHours: 30,
          recommendations: { HIRE: 3 },
        },
        expect.objectContaining({ interviewer: 'INTERVIEWER_2' }),
      ],
    });
    expect(saved).toEqual([
      {
        ...insight,
        description:
          'Kiran "KK" Khan takes 30 hours, Ishaan Iyer takes 30 hours.',
        recommendation: 'Remind Kiran "KK" Khan and INTERVIEWER_99.',
      },
    ]);
  });

  it('drops whole rows when a large company does not fit in a Groq request', async () => {
    ai.groqReplies({ items: [insight] });
    await generate({
      interviewers: Array.from({ length: 500 }, (_, index) =>
        interviewer(`id-${index}`, `Name ${index}`),
      ),
      plans: Array.from({ length: 500 }, (_, index) => plan(`Plan ${index}`)),
    });

    const { interviewerStats, cost, funnel } = groqMetrics();
    expect(ai.groqPrompt().length).toBeLessThan(21_000);
    expect(funnel).toHaveLength(1);
    for (const rows of [interviewerStats, cost]) {
      expect(rows.length).toBeGreaterThan(10);
      expect(rows.length).toBeLessThan(500);
    }
    expect(interviewerStats[0].interviewer).toBe('INTERVIEWER_1');
  });

  it.each([
    ['no AI answers', () => undefined],
    [
      'the insights have no text',
      () => {
        ai.geminiReplies([{ title: 'SECRET' }]);
        ai.groqReplies({ items: [null] });
      },
    ],
  ])('saves rule-based insights when %s', async (_name, arrange) => {
    arrange();
    const saved = await generate();

    expect(saved[0].title).toBe('Screening Stage Pipeline Concentration');
    expect(ai.logged()).toContain('Falling back to analytical heuristic');
    expect(ai.logged()).not.toMatch(/SECRET|Ishaan|Kiran|Asha|Ravi|Neon/);
  });
});

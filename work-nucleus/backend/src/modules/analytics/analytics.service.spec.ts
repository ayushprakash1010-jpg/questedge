const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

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

const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

import { mockLlmProviders } from '../../../test/mocks/llm-providers';
import { ConfigService } from '@nestjs/config';
import { DecisionType } from '@prisma/client';
import { DecisionsService } from './decisions.service';

describe('DecisionsService communication drafting', () => {
  it('uses organization name (not department/hiringPlan title), normalizes lowercase designation, and keeps SELECTED tone celebratory', async () => {
    let capturedDraft: { subject: string; body: string } | undefined;

    const createdDecision = {
      id: 'dec-1',
      applicationId: 'app-1',
      decision: DecisionType.SELECTED,
      decidedById: 'user-1',
      createdAt: new Date(),
    };

    const applicationRecord = {
      id: 'app-1',
      hiringPlanId: 'plan-1',
      currentStageId: 'stage-1',
      referralId: null,
      candidate: { id: 'cand-1', name: 'Kavita Patel', email: 'kavita@example.com' },
      hiringPlan: {
        id: 'plan-1',
        orgId: 'org-1',
        title: 'Product Engineering',
        designation: 'Senior Frontend Engineer',
        department: 'Product Engineering',
        organization: { name: 'Neon Tech' },
      },
      mandate: {
        id: 'mand-1',
        orgId: 'org-1',
        title: 'Senior Frontend Engineer',
        department: 'Product Engineering',
        organization: { name: 'Neon Tech' },
      },
      decision: null,
    };

    const mockPrisma: any = {
      candidateApplication: {
        findFirst: jest.fn().mockResolvedValue(applicationRecord),
        update: jest.fn().mockResolvedValue({}),
      },
      candidateStageHistory: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      hiringPlan: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      referral: {
        update: jest.fn().mockResolvedValue({}),
      },
      selectionDecision: {
        create: jest.fn().mockResolvedValue(createdDecision),
        findFirst: jest.fn().mockResolvedValue({
          ...createdDecision,
          approvedById: null,
          decidedBy: { id: 'user-1', name: 'Ayush', email: 'ayush@neontech.in' },
          approvedBy: null,
          application: {
            candidate: { id: 'cand-1', name: 'Kavita Patel', email: 'kavita@example.com' },
            hiringPlan: { id: 'plan-1', orgId: 'org-1', title: 'Product Engineering', designation: 'Senior Frontend Engineer' },
          },
        }),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          if (data?.communicationDraft) capturedDraft = data.communicationDraft;
          return { ...createdDecision, ...data };
        }),
      },
      orgSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      $transaction: jest.fn(async (cb: any) =>
        cb({
          selectionDecision: mockPrisma.selectionDecision,
          candidateApplication: mockPrisma.candidateApplication,
          candidateStageHistory: mockPrisma.candidateStageHistory,
          hiringPlan: mockPrisma.hiringPlan,
          referral: mockPrisma.referral,
        }),
      ),
    };

    const mockConfig = {
      get: jest.fn().mockReturnValue(undefined),
    } as unknown as ConfigService;

    const service = new DecisionsService(mockPrisma, mockConfig);
    await service.makeDecision(
      'app-1',
      'user-1',
      {
        decision: DecisionType.SELECTED,
        offerCtc: 1800000,
        offerDesignation: 'senior frontend engineer',
        joiningDate: '2027-01-01',
      },
      'org-1',
    );

    expect(mockPrisma.hiringPlan.updateMany).toHaveBeenCalledWith({
      where: { id: 'plan-1' },
      data: { filledRoles: { increment: 1 } },
    });

    // Wait briefly for fire-and-forget draftCommunication promise
    await new Promise((r) => setTimeout(r, 20));

    expect(capturedDraft).toBeDefined();
    expect(capturedDraft!.subject).toBe(
      'Offer of Employment: Senior Frontend Engineer at Neon Tech',
    );
    expect(capturedDraft!.subject).not.toContain('at Product Engineering');
    expect(capturedDraft!.body).toContain('Neon Tech');
    expect(capturedDraft!.body).toContain('Senior Frontend Engineer');
    expect(capturedDraft!.body).toContain('Neon Tech Hiring Team');
    expect(capturedDraft!.body).not.toContain('Product Engineering Hiring Team');
    expect(capturedDraft!.body).not.toMatch(/depth|weakness|reservations/i);
  });
});

describe('DecisionsService emails with AI', () => {
  const ai = mockLlmProviders(mockGenerateContent);

  /** Returns the draft that was saved. */
  const draftEmail = async () => {
    const update = jest.fn().mockResolvedValue({});
    const service = new DecisionsService(
      { selectionDecision: { update } } as any,
      ai.config,
      ai.aiCost,
    );
    await (service as any).draftCommunication(
      'dec-1',
      {
        candidate: { name: 'Asha Rao' },
        hiringPlan: {
          orgId: 'org-1',
          designation: 'Engineer',
          organization: { name: 'Neon Tech' },
        },
      },
      { decision: DecisionType.SELECTED, offerCtc: 1800000 },
    );
    return update.mock.calls[0][0].data.communicationDraft;
  };

  it('saves the email Gemini wrote', async () => {
    ai.geminiReplies({ subject: 'Welcome', body: 'Dear Asha' });

    await expect(draftEmail()).resolves.toEqual({
      subject: 'Welcome',
      body: 'Dear Asha',
    });
    expect(ai.costRows()[0]).toMatchObject({
      orgId: 'org-1',
      agentName: 'decisions.draft_communication',
    });
  });

  it.each([
    ['Gemini is down', () => undefined],
    [
      'the email has no subject',
      () => ai.geminiReplies({ subject: ' ', body: 'SECRET-ANSWER' }),
    ],
  ])(
    'saves the standard email when %s, without asking Groq or logging anything personal',
    async (_name, arrange) => {
      arrange();
      ai.groqReplies({ subject: 'From Groq', body: 'From Groq' });

      await expect(draftEmail()).resolves.toEqual({
        subject: 'Offer of Employment: Engineer at Neon Tech',
        body: expect.stringContaining('Proposed Annual CTC: ₹18,00,000'),
      });
      expect(ai.groqCalls()).toBe(0);
      expect(ai.logged()).toContain('decisions.draft_communication');
      expect(ai.logged()).not.toMatch(
        /SECRET-ANSWER|Asha|18,00,000|1800000|Neon/,
      );
    },
  );
});

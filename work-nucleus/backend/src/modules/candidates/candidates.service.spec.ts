import { CandidatesService } from './candidates.service';

describe('CandidatesService', () => {
  it('exposes referralId, mandateId, and isApplicationRecord on both plan and referral candidate applications', async () => {
    const mockPrisma: any = {
      candidate: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'cand-1',
            name: 'Alice',
            email: 'alice@example.com',
            createdAt: new Date(),
            applications: [
              {
                id: 'app-1',
                hiringPlanId: 'hp-backing-1',
                mandateId: 'mandate-1',
                referralId: 'ref-1',
                candidateProfileId: 'cp-1',
                status: 'ACTIVE',
                aiMatchScore: 88,
                aiMatchSummary: 'Strong',
                appliedAt: new Date(),
                hiringPlan: { id: 'hp-backing-1', title: 'Backend Eng' },
                mandate: { id: 'mandate-1', title: 'Backend Eng' },
                offer: null,
                candidateProfile: { id: 'cp-1', resumeUrl: null },
              },
            ],
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
      },
      referral: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'ref-2',
            mandateId: 'mandate-2',
            status: 'ACTIVATED',
            recruiterNote: 'Great dev',
            aiMatchScore: 91,
            aiMatchSummary: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            mandate: { id: 'mandate-2', title: 'Frontend Eng' },
            candidateProfile: {
              id: 'cp-2',
              name: 'Bob',
              email: 'bob@example.com',
              phone: null,
              currentDesignation: null,
              currentCompany: null,
              city: null,
              country: null,
              resumeUrl: null,
              skills: [],
              experienceYears: null,
            },
          },
        ]),
      },
    };

    const service = new CandidatesService(mockPrisma);
    const result = await service.findAll('org-1', { page: 1, limit: 20 } as any);

    expect(result.data).toHaveLength(2);
    expect(result.data[0].applications[0]).toEqual(
      expect.objectContaining({
        id: 'app-1',
        referralId: 'ref-1',
        mandateId: 'mandate-1',
        isReferral: true,
        isApplicationRecord: true,
      }),
    );
    expect(result.data[1].applications[0]).toEqual(
      expect.objectContaining({
        id: 'ref-2',
        referralId: 'ref-2',
        mandateId: 'mandate-2',
        isReferral: true,
        isApplicationRecord: false,
      }),
    );
  });
});

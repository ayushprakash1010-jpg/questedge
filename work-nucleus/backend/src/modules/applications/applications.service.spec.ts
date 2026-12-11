import { ApplicationsService } from './applications.service';

describe('ApplicationsService.getDetail background backfill', () => {
  it('backfills missing candidate background fields and education from CandidateProfile', async () => {
    const prisma: any = {
      candidateApplication: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'app-1',
          candidate: {
            id: 'cand-1',
            name: 'Deepak Shaw',
            email: 'deepak@example.com',
            resumeUrl: null,
            currentRole: null,
            currentCompany: null,
            experienceYears: null,
            education: null,
            expectedCtc: null,
            noticePeriodDays: null,
          },
          candidateProfile: {
            id: 'cp-1',
            resumeUrl: 'resumes/cp-1/deepak.pdf',
            currentDesignation: 'Assistant HR Manager',
            currentCompany: 'Work India',
            experienceYears: '4.0',
            education: ['MBA — Sister Nivedita University', 'B.A. — Calcutta University'],
            currentCtc: '800000',
            expectedCtc: '1200000',
            noticePeriodDays: 30,
          },
          mandate: { id: 'm-1', title: 'Core HR' },
          hiringPlan: { id: 'hp-1', title: 'Core HR', department: 'HR', designation: 'Core HR' },
          currentStage: { id: 'st-1', name: 'Sourced', stageType: 'SCREENING' },
          stageHistory: [],
          offer: null,
          decision: null,
        }),
      },
    };

    const service = new ApplicationsService(prisma, {} as any, {} as any);
    const detail = await service.getDetail('app-1', 'org-1');

    expect((detail.candidate as any).resumeUrl).toBe('resumes/cp-1/deepak.pdf');
    expect((detail.candidate as any).currentRole).toBe('Assistant HR Manager');
    expect((detail.candidate as any).currentCompany).toBe('Work India');
    expect((detail.candidate as any).experienceYears).toBe('4.0');
    expect((detail.candidate as any).education).toBe(
      'MBA — Sister Nivedita University · B.A. — Calcutta University',
    );
    expect((detail.candidate as any).expectedCtc).toBe('1200000');
    expect((detail.candidate as any).currentCtc).toBe('800000');
    expect((detail.candidate as any).noticePeriodDays).toBe(30);
  });
});

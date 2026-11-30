import { SearchService } from './search.service';

describe('SearchService', () => {
  function buildPrisma() {
    return {
      candidate: { findMany: jest.fn().mockResolvedValue([]) },
      mandate: { findMany: jest.fn().mockResolvedValue([]) },
      hiringPlan: { findMany: jest.fn().mockResolvedValue([]) },
      hiringAssessment: { findMany: jest.fn().mockResolvedValue([]) },
      offer: { findMany: jest.fn().mockResolvedValue([]) },
      bgvProfile: { findMany: jest.fn().mockResolvedValue([]) },
      referral: { findMany: jest.fn().mockResolvedValue([]) },
      candidateApplication: { findMany: jest.fn().mockResolvedValue([]) },
    } as any;
  }

  it('returns empty results without querying Prisma for blank or <2 char queries', async () => {
    const prisma = buildPrisma();
    const svc = new SearchService(prisma);

    const res = await svc.searchForUser(
      { id: 'u1', orgId: 'org-1', userType: 'COMPANY_ADMIN', role: 'ADMIN' },
      ' a ',
    );

    expect(res.portal).toBe('company');
    expect(res.candidates).toEqual([]);
    expect(prisma.candidate.findMany).not.toHaveBeenCalled();
    expect(prisma.mandate.findMany).not.toHaveBeenCalled();
  });

  it('fails closed for company users without orgId (tenant isolation)', async () => {
    const prisma = buildPrisma();
    const svc = new SearchService(prisma);

    const res = await svc.searchForUser(
      { id: 'u1', userType: 'COMPANY_ADMIN', role: 'ADMIN' },
      'frontend',
    );

    expect(res.candidates).toEqual([]);
    expect(prisma.candidate.findMany).not.toHaveBeenCalled();
  });

  it('gates Offers and BGV searches strictly by Company RBAC role', async () => {
    const prisma = buildPrisma();
    const svc = new SearchService(prisma);

    // VIEWER: neither Offers nor BGV queried
    await svc.searchForUser(
      { id: 'u1', orgId: 'org-1', userType: 'COMPANY_USER', role: 'VIEWER' },
      'kavita',
    );
    expect(prisma.candidate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ orgId: 'org-1' }) }),
    );
    expect(prisma.mandate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ orgId: 'org-1' }) }),
    );
    expect(prisma.hiringAssessment.findMany).toHaveBeenCalled();
    expect(prisma.offer.findMany).not.toHaveBeenCalled();
    expect(prisma.bgvProfile.findMany).not.toHaveBeenCalled();

    jest.clearAllMocks();

    // HIRING_MANAGER: Offers allowed, BGV denied
    await svc.searchForUser(
      { id: 'u2', orgId: 'org-1', userType: 'COMPANY_USER', role: 'HIRING_MANAGER' },
      'kavita',
    );
    expect(prisma.offer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ orgId: 'org-1' }) }),
    );
    expect(prisma.bgvProfile.findMany).not.toHaveBeenCalled();

    jest.clearAllMocks();

    // HR: both Offers and BGV allowed
    await svc.searchForUser(
      { id: 'u3', orgId: 'org-1', userType: 'COMPANY_USER', role: 'HR' },
      'kavita',
    );
    expect(prisma.offer.findMany).toHaveBeenCalled();
    expect(prisma.bgvProfile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ orgId: 'org-1' }) }),
    );
  });

  it('scopes recruiter search to ACTIVE mandates and recruiter own referrals', async () => {
    const prisma = buildPrisma();
    prisma.mandate.findMany.mockResolvedValue([
      { id: 'm1', title: 'Senior Frontend', status: 'ACTIVE', organization: { name: 'Neon Tech' } },
    ]);
    prisma.referral.findMany.mockResolvedValue([
      {
        id: 'r1',
        status: 'HIRED',
        mandate: { id: 'm1', title: 'Senior Frontend', organization: { name: 'Neon Tech' } },
        candidateProfile: { name: 'Kavita Patel', email: 'kavita@example.com' },
      },
    ]);
    const svc = new SearchService(prisma);

    const res = await svc.searchForUser(
      { id: 'rec-1', userType: 'RECRUITER' },
      'frontend',
    );

    expect(res.portal).toBe('recruiter');
    expect(res.mandates).toHaveLength(1);
    expect(res.referrals).toHaveLength(1);
    expect(prisma.mandate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'ACTIVE' }),
      }),
    );
    expect(prisma.referral.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ recruiterId: 'rec-1' }),
      }),
    );
    expect(prisma.candidate.findMany).not.toHaveBeenCalled();
  });

  it('scopes candidate search to direct-apply ACTIVE jobs and candidate own applications & referrals', async () => {
    const prisma = buildPrisma();
    const svc = new SearchService(prisma);

    const res = await svc.searchForUser(
      { id: 'cand-prof-1', userType: 'CANDIDATE' },
      'react',
    );

    expect(res.portal).toBe('candidate');
    expect(prisma.mandate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'ACTIVE',
          acceptsDirectApply: true,
        }),
      }),
    );
    expect(prisma.candidateApplication.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ candidateProfileId: 'cand-prof-1' }),
      }),
    );
    expect(prisma.referral.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ candidateProfileId: 'cand-prof-1' }),
      }),
    );
  });
});

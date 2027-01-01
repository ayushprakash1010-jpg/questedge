import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ClientCompanyKind } from '@prisma/client';
import { ClientCompaniesService } from './client-companies.service';

describe('ClientCompaniesService', () => {
  const prisma = {
    clientCompany: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    mandate: { count: jest.fn() },
  };
  const service = new ClientCompaniesService(prisma as any);

  beforeEach(() => jest.clearAllMocks());

  it('scopes list queries to the caller orgId', async () => {
    prisma.clientCompany.findMany.mockResolvedValue([]);
    await service.list('org-example', { kind: ClientCompanyKind.CLIENT_COMPANY });
    expect(prisma.clientCompany.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          orgId: 'org-example',
          kind: ClientCompanyKind.CLIENT_COMPANY,
          isActive: true,
        },
      }),
    );
  });

  it('rejects linking a parent partner agency from another organization', async () => {
    prisma.clientCompany.findFirst.mockResolvedValue(null);
    await expect(
      service.create('org-example', {
        kind: ClientCompanyKind.CLIENT_COMPANY,
        parentId: 'agency-from-other-org',
        name: 'Acme Holdings',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.clientCompany.create).not.toHaveBeenCalled();
  });

  it('rejects updating or deactivating another org record', async () => {
    prisma.clientCompany.findFirst.mockResolvedValue(null);
    await expect(
      service.update('org-example', 'other-org-client', { name: 'Hijack' }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.deactivate('org-example', 'other-org-client'),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects setting a company as its own parent agency', async () => {
    prisma.clientCompany.findFirst.mockResolvedValue({
      id: 'c-1',
      orgId: 'org-example',
      kind: ClientCompanyKind.CLIENT_COMPANY,
    });
    await expect(
      service.update('org-example', 'c-1', { parentId: 'c-1' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('normalizes website URLs and strips unsafe schemes', async () => {
    prisma.clientCompany.create.mockImplementation(async ({ data }: any) => data);
    const created = await service.create('org-example', {
      name: 'Acme Holdings',
      website: 'beyondwealth.in',
      internalCode: '  FI-BW  ',
    });
    expect(created.website).toBe('https://beyondwealth.in');
    expect(created.internalCode).toBe('FI-BW');

    await expect(
      service.create('org-example', {
        name: 'Bad Site',
        website: 'javascript:alert(1)',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  describe('editing a client that live jobs already show', () => {
    const existing = {
      id: 'c-1',
      orgId: 'org-example',
      kind: ClientCompanyKind.CLIENT_COMPANY,
      name: 'Acme Holdings',
      description: 'Wealth advisory firm.',
      internalCode: 'CLT-0009',
      contactName: 'Test Contact',
    };
    const unsafe = 'Wealth advisory firm.\nInternal Remarks: margin is 40000';

    beforeEach(() => {
      prisma.clientCompany.findFirst.mockResolvedValue(existing);
      prisma.clientCompany.update.mockImplementation(async ({ data }: any) => data);
      prisma.mandate.count.mockResolvedValue(2);
    });

    it('rejects internal details in the public name or description', async () => {
      await expect(
        service.update('org-example', 'c-1', { description: unsafe }),
      ).rejects.toThrow(/Changes not saved.*Internal Remarks/);
      await expect(
        service.update('org-example', 'c-1', { name: 'Acme (CLT-0009)' }),
      ).rejects.toThrow(/CLT-0009/);
      expect(prisma.mandate.count).toHaveBeenCalledWith({
        where: {
          orgId: 'org-example',
          clientCompanyId: 'c-1',
          hideClientIdentity: false,
          status: { not: 'DRAFT' },
        },
      });
      expect(prisma.clientCompany.update).not.toHaveBeenCalled();
    });

    it('allows them while no live job shows the client', async () => {
      prisma.mandate.count.mockResolvedValue(0);
      await service.update('org-example', 'c-1', { name: 'CLT-0009' });
      expect(prisma.clientCompany.update).toHaveBeenCalledTimes(1);
    });

    it('never blocks clean text, internal fields, deactivating or reactivating', async () => {
      prisma.clientCompany.findFirst.mockResolvedValue({ ...existing, description: unsafe });
      await service.update('org-example', 'c-1', { description: 'Wealth advisory in Mumbai.' });
      await service.update('org-example', 'c-1', { internalNotes: 'Internal Remarks: call first' });
      await service.update('org-example', 'c-1', { isActive: true });
      await service.deactivate('org-example', 'c-1');
      expect(prisma.clientCompany.update).toHaveBeenCalledTimes(4);
      expect(prisma.mandate.count).not.toHaveBeenCalled();
    });
  });

  describe('renaming an agency that live jobs show as "Posted via"', () => {
    const postedVia = {
      orgId: 'org-example',
      partnerAgencyId: 'a-1',
      showPostedVia: true,
      status: { not: 'DRAFT' },
    };

    beforeEach(() => {
      prisma.clientCompany.findFirst.mockResolvedValue({
        id: 'a-1',
        orgId: 'org-example',
        kind: ClientCompanyKind.PARTNER_AGENCY,
        name: 'Initech Partners',
        internalCode: 'AGY-2041',
        contactName: 'Test Contact',
      });
      prisma.clientCompany.update.mockImplementation(async ({ data }: any) => data);
      prisma.mandate.count.mockImplementation(async ({ where }: any) =>
        where.partnerAgencyId ? 1 : 0,
      );
    });

    it.each(['Initech CLT-0004', 'Initech (AGY-2041)', 'Initech - Test Contact'])(
      'rejects "%s", including when the jobs hide their client',
      async (name) => {
        await expect(service.update('org-example', 'a-1', { name })).rejects.toThrow(
          /Changes not saved.*"Posted via" badge/,
        );
        // No `hideClientIdentity` filter: hidden jobs show the badge too
        expect(prisma.mandate.count).toHaveBeenCalledWith({ where: postedVia });
        expect(prisma.clientCompany.update).not.toHaveBeenCalled();
      },
    );

    it('allows clean names, and any name while no live job shows the badge', async () => {
      await service.update('org-example', 'a-1', { name: 'Initech Partners India' });
      expect(prisma.mandate.count).not.toHaveBeenCalled();
      prisma.mandate.count.mockResolvedValue(0);
      await service.update('org-example', 'a-1', { name: 'Initech CLT-0004' });
      expect(prisma.clientCompany.update).toHaveBeenCalledTimes(2);
    });
  });
});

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
  };
  const service = new ClientCompaniesService(prisma as any);

  beforeEach(() => jest.clearAllMocks());

  it('scopes list queries to the caller orgId', async () => {
    prisma.clientCompany.findMany.mockResolvedValue([]);
    await service.list('org-ignova', { kind: ClientCompanyKind.CLIENT_COMPANY });
    expect(prisma.clientCompany.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          orgId: 'org-ignova',
          kind: ClientCompanyKind.CLIENT_COMPANY,
          isActive: true,
        },
      }),
    );
  });

  it('rejects linking a parent partner agency from another organization', async () => {
    prisma.clientCompany.findFirst.mockResolvedValue(null);
    await expect(
      service.create('org-ignova', {
        kind: ClientCompanyKind.CLIENT_COMPANY,
        parentId: 'agency-from-other-org',
        name: 'Morag Finserve',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.clientCompany.create).not.toHaveBeenCalled();
  });

  it('rejects updating or deactivating another org record', async () => {
    prisma.clientCompany.findFirst.mockResolvedValue(null);
    await expect(
      service.update('org-ignova', 'other-org-client', { name: 'Hijack' }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.deactivate('org-ignova', 'other-org-client'),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects setting a company as its own parent agency', async () => {
    prisma.clientCompany.findFirst.mockResolvedValue({
      id: 'c-1',
      orgId: 'org-ignova',
      kind: ClientCompanyKind.CLIENT_COMPANY,
    });
    await expect(
      service.update('org-ignova', 'c-1', { parentId: 'c-1' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('normalizes website URLs and strips unsafe schemes', async () => {
    prisma.clientCompany.create.mockImplementation(async ({ data }: any) => data);
    const created = await service.create('org-ignova', {
      name: 'Beyond Wealth',
      website: 'beyondwealth.in',
      internalCode: '  FI-BW  ',
    });
    expect(created.website).toBe('https://beyondwealth.in');
    expect(created.internalCode).toBe('FI-BW');

    await expect(
      service.create('org-ignova', {
        name: 'Bad Site',
        website: 'javascript:alert(1)',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});

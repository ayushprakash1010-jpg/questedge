import { BadRequestException } from '@nestjs/common';
import { SettingsService } from './settings.service';

describe('SettingsService validation', () => {
  it('rejects unknown setting keys and invalid bgvProvider values', async () => {
    const prisma: any = {
      orgSettings: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'set-1',
          orgId: 'org-1',
          settings: { bgvProvider: 'authbridge' },
        }),
        update: jest.fn().mockImplementation(({ data }) =>
          Promise.resolve({ id: 'set-1', orgId: 'org-1', settings: data.settings }),
        ),
      },
    };
    const svc = new SettingsService(prisma);

    await expect(
      svc.update('org-1', { unknownKey: true }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      svc.update('org-1', { bgvProvider: 'kpmg' }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      svc.update('org-1', { scoringWeights: { technical: 50, hr: 20 } }),
    ).rejects.toThrow(BadRequestException);

    const updated = await svc.update('org-1', {
      bgvProvider: 'OnGrid',
      maxInterviewRounds: 5,
    });
    expect((updated.settings as any).bgvProvider).toBe('ongrid');
    expect((updated.settings as any).maxInterviewRounds).toBe(5);
  });

  it('updates organization profile fields safely and normalizes/validates website URLs', async () => {
    const prisma: any = {
      organization: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'org-1',
          name: 'Example Consulting LLP',
          industry: 'General',
          description: null,
          website: null,
          location: null,
          companySize: null,
        }),
        update: jest.fn().mockImplementation(({ data }) =>
          Promise.resolve({
            id: 'org-1',
            name: 'Example Consulting LLP',
            industry: 'General',
            description: null,
            website: null,
            location: null,
            companySize: null,
            ...data,
          }),
        ),
      },
    };
    const svc = new SettingsService(prisma);

    await expect(
      svc.updateOrganization('org-1', { website: 'javascript:alert(1)' }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      svc.updateOrganization('org-1', { name: '   ' }),
    ).rejects.toThrow(BadRequestException);

    const updated = await svc.updateOrganization('org-1', {
      name: '  Example AI  ',
      industry: 'AI & Consulting',
      description: '  Boutique AI engineering & advisory firm.  ',
      website: 'example.test',
      location: 'Bengaluru, India',
      companySize: '11-50',
    });

    expect(updated.name).toBe('Example AI');
    expect(updated.website).toBe('https://example.test');
    expect(updated.description).toBe('Boutique AI engineering & advisory firm.');
    expect(updated.location).toBe('Bengaluru, India');
    expect(updated.companySize).toBe('11-50');

    const cleared = await svc.updateOrganization('org-1', {
      website: '   ',
      description: '',
    });
    expect(cleared.website).toBeNull();
    expect(cleared.description).toBeNull();
  });
});

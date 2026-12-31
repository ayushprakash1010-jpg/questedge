import { savingClient } from '../../../test/mocks/prisma-rows';
import { ClientCompaniesService } from './client-companies.service';

const ORG = 'org-1';
const company = (id: string, name: string, over: Record<string, any> = {}) => ({
  id,
  orgId: ORG,
  kind: 'CLIENT_COMPANY',
  parentId: null,
  name,
  industry: null,
  description: null,
  website: null,
  location: null,
  companySize: null,
  internalCode: null,
  contactName: null,
  contactEmail: null,
  contactPhone: null,
  internalNotes: null,
  isActive: true,
  createdAt: new Date('2026-01-01'),
  ...over,
});
const job = (id: string, over: Record<string, any> = {}) => ({
  id,
  orgId: ORG,
  title: `Job ${id}`,
  status: 'ACTIVE',
  hideClientIdentity: false,
  clientCompanyId: null,
  partnerAgencyId: null,
  organization: { id: ORG, name: 'Our Agency' },
  ...over,
});

function setup(clientCompany: any[], mandate: any[] = []) {
  const data: Record<string, any[]> = { clientCompany, mandate, auditLog: [] };
  const prisma = savingClient(data);
  const service = new ClientCompaniesService(prisma);
  const find = (id: string) => data.clientCompany.find((row) => row.id === id);
  return { data, prisma, service, find, merge: (kept = 'keep', other = 'dup') => service.merge(ORG, 'user-1', kept, other) };
}

describe('warning about a client company that is already saved', () => {
  const saved = [
    company('a', 'Acme Labs Pvt. Ltd.', { isActive: false }),
    company('b', 'Acme Laboratories'),
    company('c', 'ACME-LABS', { kind: 'PARTNER_AGENCY' }),
    company('d', 'acme labs', { orgId: 'org-2' }),
  ];

  it('finds the same name however it is typed, inactive ones too, in this company and kind only', async () => {
    const { service } = setup(saved);
    const ids = async (query: any) => (await service.findSimilar(ORG, query)).map(({ id }) => id);

    expect(await ids({ name: 'ACME labs' })).toEqual(['a']);
    expect(await ids({ name: 'Acme Labs', kind: 'PARTNER_AGENCY' })).toEqual(['c']);
    expect(await ids({ name: 'Acme Labs', excludeId: 'a' })).toEqual([]);
    expect(await ids({ name: ' ' })).toEqual([]);
  });

  it('still saves, and reports the possible duplicate', async () => {
    const { data, service } = setup([...saved]);
    const created = await service.create(ORG, { name: 'Acme Labs' });
    expect(created).toMatchObject({ name: 'Acme Labs' });
    expect(created.possibleDuplicates.map(({ id }) => id)).toEqual(['a']);
    expect(data.clientCompany).toHaveLength(5);

    const renamed = await service.update(ORG, 'b', { name: 'Acme Labs' });
    expect(renamed.possibleDuplicates.map(({ id }) => id)).toEqual(['a', created.id]);
    const other = await service.update(ORG, 'b', { location: 'Pune' });
    expect(other.possibleDuplicates).toEqual([]);
  });
});

describe('merging a duplicate client company', () => {
  it('moves its jobs and clients, keeps every note, and deactivates it', async () => {
    const { data, find, merge } = setup(
      [
        company('keep', 'Acme Labs', { location: 'Pune', internalCode: 'C-1', internalNotes: 'Pays in 30 days' }),
        company('dup', 'ACME LABS LTD', {
          location: 'Mumbai',
          industry: 'Software',
          internalCode: 'C-2',
          contactName: 'Meera Iyer',
          contactPhone: '000',
          internalNotes: 'Ask for Meera',
        }),
      ],
      [
        job('1', { clientCompanyId: 'dup' }),
        job('2', { clientCompanyId: 'dup', status: 'CLOSED' }),
        job('3', { clientCompanyId: 'other' }),
        job('4', { clientCompanyId: 'dup', orgId: 'org-2' }),
      ],
    );
    const result = await merge();

    expect(result).toMatchObject({ id: 'keep', mergedId: 'dup', movedJobs: 2 });
    expect(data.mandate.map(({ clientCompanyId }) => clientCompanyId)).toEqual(['keep', 'keep', 'other', 'dup']);
    expect(find('keep')).toMatchObject({
      name: 'Acme Labs',
      location: 'Pune',
      industry: 'Software',
      internalCode: 'C-1',
      contactName: 'Meera Iyer',
      contactPhone: '000',
      isActive: true,
      internalNotes: 'Pays in 30 days\n\nFrom "ACME LABS LTD":\nInternal code: C-2\nAsk for Meera',
    });
    // Deactivated with its own details, so nothing is lost
    expect(find('dup')).toMatchObject({ isActive: false, location: 'Mumbai', internalNotes: 'Ask for Meera' });
    expect(data.auditLog).toEqual([
      expect.objectContaining({
        orgId: ORG,
        userId: 'user-1',
        action: 'CLIENT_COMPANY_MERGED',
        entityId: 'keep',
        changes: { duplicateId: 'dup', movedJobs: 2, movedClients: 0 },
      }),
    ]);
  });

  it("never mixes two people's contact details", async () => {
    const { find, merge } = setup([
      company('keep', 'Acme', { contactName: 'Asha Rao' }),
      company('dup', 'Acme', { contactName: 'Meera Iyer', contactPhone: '000' }),
    ]);
    await merge();
    expect(find('keep')).toMatchObject({ contactName: 'Asha Rao', contactPhone: null });
    expect(find('keep').internalNotes).toBe('From "Acme":\nContact: Meera Iyer, 000');
  });

  it('merges agencies with the jobs they posted and the clients under them', async () => {
    const agency = { kind: 'PARTNER_AGENCY' };
    const { data, find, merge } = setup(
      [
        company('keep', 'Talent Co', agency),
        company('dup', 'Talent Co.', agency),
        company('client', 'Acme', { parentId: 'dup' }),
      ],
      [job('1', { partnerAgencyId: 'dup', clientCompanyId: 'client' })],
    );
    await merge();
    expect(data.mandate[0]).toMatchObject({ partnerAgencyId: 'keep', clientCompanyId: 'client' });
    expect(find('client').parentId).toBe('keep');
  });

  it.each([
    ['the same company', 'keep', 'keep', 'two different companies'],
    ['a company of another organization', 'keep', 'foreign', 'not found'],
    ['a client into an agency', 'agency', 'keep', 'can’t be merged'],
    ['into an inactive company', 'inactive', 'keep', 'Reactivate it first'],
  ])('refuses to merge %s, and changes nothing', async (_name, kept, other, message) => {
    const { data, merge } = setup(
      [
        company('keep', 'Acme'),
        company('foreign', 'Acme', { orgId: 'org-2' }),
        company('agency', 'Acme', { kind: 'PARTNER_AGENCY' }),
        company('inactive', 'Acme', { isActive: false }),
      ],
      [job('1', { clientCompanyId: 'keep' })],
    );
    const before = JSON.stringify([data.mandate, data.auditLog, data.clientCompany.map(({ isActive }) => isActive)]);
    await expect(merge(kept, other)).rejects.toThrow(message);
    expect(JSON.stringify([data.mandate, data.auditLog, data.clientCompany.map(({ isActive }) => isActive)])).toBe(before);
  });

  it('refuses when a published job would start showing internal details', async () => {
    const { data, find, merge } = setup(
      [
        company('keep', 'Acme', { internalCode: 'CLT-0009' }),
        // Fine on its own, but it names the kept company's code
        company('dup', 'Acme', { description: 'Also known as CLT-0009' }),
      ],
      [job('1', { clientCompanyId: 'keep' })],
    );
    await expect(merge()).rejects.toThrow(/Not merged.*Job 1.*CLT-0009/);
    expect(find('dup').isActive).toBe(true);
    expect(data.auditLog).toEqual([]);
  });

  it('undoes everything when a step fails', async () => {
    const { data, prisma, find, merge } = setup(
      [company('keep', 'Acme'), company('dup', 'Acme')],
      [job('1', { clientCompanyId: 'dup' })],
    );
    prisma.auditLog.create.mockRejectedValue(new Error('database went away'));
    await expect(merge()).rejects.toThrow('database went away');
    expect(data.mandate[0].clientCompanyId).toBe('dup');
    expect(find('dup').isActive).toBe(true);
  });

  it('only happens once when two people merge the same pair in opposite directions', async () => {
    const { data, merge } = setup(
      [company('keep', 'Acme'), company('dup', 'Acme')],
      [job('1', { clientCompanyId: 'dup' })],
    );
    const results = await Promise.allSettled([merge('keep', 'dup'), merge('dup', 'keep')]);
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
    expect(data.clientCompany.map(({ isActive }) => isActive)).toEqual([true, false]);
    expect(data.mandate[0].clientCompanyId).toBe('keep');
  });
});

import { BadRequestException, NotFoundException } from '@nestjs/common';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { OfferTemplatesService } from './offer-templates.service';

const ORG = 'org-1';

const template = (overrides: Record<string, unknown> = {}) => ({
  id: 'tpl-1',
  orgId: ORG,
  name: 'Standard',
  body: '<p>Hello</p>',
  variables: [],
  version: 1,
  isActive: true,
  ...overrides,
});

function setup(own: any[] = [template()]) {
  const data: Record<string, any[]> = {
    offerTemplate: [...own, template({ id: 'tpl-other', orgId: 'org-2' })],
  };
  return { data, service: new OfferTemplatesService(savingClient(data)) };
}

describe('OfferTemplatesService', () => {
  it.each<[string, (service: OfferTemplatesService) => Promise<unknown>]>([
    ['read', (s) => s.findOne(ORG, 'tpl-other')],
    ['change', (s) => s.update(ORG, 'tpl-other', { name: 'X' })],
    ['deactivate', (s) => s.deactivate(ORG, 'tpl-other')],
    ['preview', (s) => s.preview(ORG, 'tpl-other', {})],
  ])("cannot %s another organisation's template", async (_what, act) => {
    const { data, service } = setup();
    const before = JSON.stringify(data);
    await expect(act(service)).rejects.toThrow(NotFoundException);
    expect(JSON.stringify(data)).toBe(before);
  });

  it('creates a template for the signed-in user and organisation', async () => {
    const { data, service } = setup();
    await service.create(ORG, 'user-1', { name: 'Intern', body: '<p>Hi</p>' });
    expect(data.offerTemplate.at(-1)).toMatchObject({
      orgId: ORG,
      createdById: 'user-1',
      name: 'Intern',
      variables: [],
    });
  });

  describe('list', () => {
    const inactive = template({ id: 'tpl-2', isActive: false });

    it("returns only the organisation's own templates", async () => {
      const { service } = setup([template(), inactive]);
      const ids = async (opts?: any) => (await service.list(ORG, opts)).map((t) => t.id);
      await expect(ids()).resolves.toEqual(['tpl-1', 'tpl-2']);
      await expect(ids({ activeOnly: true })).resolves.toEqual(['tpl-1']);
    });

    it('gives a new organisation one starter template, once', async () => {
      const { data, service } = setup([]);
      const first = await service.list(ORG, { seedForUserId: 'user-1' });
      expect(first).toEqual([
        expect.objectContaining({ orgId: ORG, createdById: 'user-1', name: 'Standard Offer Letter' }),
      ]);
      // isActive is filled in by the database
      data.offerTemplate.at(-1).isActive = true;
      await service.list(ORG, { seedForUserId: 'user-1' });
      expect(data.offerTemplate.filter((t) => t.orgId === ORG)).toHaveLength(1);
    });

    it('does not add a starter when every template was switched off on purpose', async () => {
      const { data, service } = setup([inactive]);
      await expect(
        service.list(ORG, { activeOnly: true, seedForUserId: 'user-1' }),
      ).resolves.toEqual([]);
      expect(data.offerTemplate).toHaveLength(2);
    });

    it('does not add a starter without a user to own it', async () => {
      const { data, service } = setup([]);
      await expect(service.list(ORG)).resolves.toEqual([]);
      expect(data.offerTemplate).toHaveLength(1);
    });
  });

  describe('update', () => {
    it.each([
      ['a new body', { body: '<p>Changed</p>' }, 2],
      ['new variables', { variables: [] }, 2],
      ['the same body again', { body: '<p>Hello</p>' }, 1],
      ['only a new name', { name: 'Renamed' }, 1],
      ['switching it off', { isActive: false }, 1],
    ])('%s leaves it at the right version', async (_what, dto, version) => {
      const { data, service } = setup();
      await service.update(ORG, 'tpl-1', dto as any);
      expect(data.offerTemplate[0]).toMatchObject({ ...dto, version });
    });
  });

  it('deactivates a template without deleting it', async () => {
    const { data, service } = setup();
    await service.deactivate(ORG, 'tpl-1');
    expect(data.offerTemplate[0].isActive).toBe(false);
  });

  it('previews with the sample data it was given and rejects anything else', async () => {
    const { service } = setup();
    await expect(service.preview(ORG, 'tpl-1', { a: 1 })).resolves.toEqual({
      name: 'Standard',
      body: '<p>Hello</p>',
      sampleData: { a: 1 },
    });
    for (const bad of [null, 'text']) {
      await expect(service.preview(ORG, 'tpl-1', bad as any)).rejects.toThrow(BadRequestException);
    }
  });
});

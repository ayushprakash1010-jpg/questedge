import { BadRequestException, NotFoundException } from '@nestjs/common';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { PublishingService } from './publishing.service';

const ORG = 'org-1';
const SITE = 'https://app.example.com';

function setup(options: { planStatus?: string; jdStatus?: string | null; listings?: any[] } = {}) {
  const { planStatus = 'DRAFT', jdStatus = 'APPROVED', listings = [] } = options;
  const jd = jdStatus && { id: 'jd-1', version: 2, status: jdStatus };
  const data: Record<string, any[]> = {
    hiringPlan: [
      { id: 'plan-1', orgId: ORG, status: planStatus, jobDescriptions: jd ? [jd] : [] },
      { id: 'plan-other', orgId: 'org-2', status: 'DRAFT', jobDescriptions: [jd] },
    ],
    jobDescription: jd ? [jd] : [],
    jobPublishing: listings,
  };
  const prisma = savingClient(data);
  const config = { get: (key: string) => (key === 'FRONTEND_URL' ? SITE : undefined) };
  return { data, prisma, service: new PublishingService(prisma, config as any) };
}

const listing = (overrides = {}) => ({
  id: 'pub-1',
  orgId: ORG,
  hiringPlanId: 'plan-1',
  channel: 'LINKEDIN',
  status: 'PUBLISHED',
  publicSlug: 'abc123',
  ...overrides,
});

describe('PublishingService', () => {
  describe('publish', () => {
    it('creates a listing for the organisation and returns its public link', async () => {
      const { data, service } = setup();
      const result = await service.publish(ORG, 'plan-1', 'LINKEDIN');

      expect(data.jobPublishing).toHaveLength(1);
      const [saved] = data.jobPublishing;
      expect(saved).toMatchObject({
        orgId: ORG,
        hiringPlanId: 'plan-1',
        jobDescriptionId: 'jd-1',
        channel: 'LINKEDIN',
        status: 'PUBLISHED',
      });
      expect(saved.publicSlug).toMatch(/^[0-9a-f]{12}$/);
      expect(result.publicUrl).toBe(`${SITE}/jobs/${saved.publicSlug}`);
    });

    it('marks the job description as published and a draft plan as active', async () => {
      const { data, service } = setup();
      await service.publish(ORG, 'plan-1', 'LINKEDIN');
      expect(data.jobDescription[0].status).toBe('PUBLISHED');
      expect(data.hiringPlan[0].status).toBe('ACTIVE');
    });

    it('does not touch a plan or job description that is already live', async () => {
      const { prisma, service } = setup({ planStatus: 'ACTIVE', jdStatus: 'PUBLISHED' });
      await service.publish(ORG, 'plan-1', 'LINKEDIN');
      expect(prisma.hiringPlan.update).not.toHaveBeenCalled();
      expect(prisma.jobDescription.update).not.toHaveBeenCalled();
    });

    it('only considers approved or published job descriptions, newest first', async () => {
      const { prisma, service } = setup();
      await service.publish(ORG, 'plan-1', 'LINKEDIN');
      expect(prisma.hiringPlan.findFirst.mock.calls[0][0].include.jobDescriptions).toEqual({
        where: { status: { in: ['APPROVED', 'PUBLISHED'] } },
        orderBy: { version: 'desc' },
        take: 1,
      });
    });

    it('refuses when no job description is approved', async () => {
      const { data, service } = setup({ jdStatus: null });
      await expect(service.publish(ORG, 'plan-1', 'LINKEDIN')).rejects.toThrow(BadRequestException);
      expect(data.jobPublishing).toHaveLength(0);
      expect(data.hiringPlan[0].status).toBe('DRAFT');
    });

    it.each([
      ['CANCELLED', 'This hiring plan is cancelled. Reopen it'],
      ['COMPLETED', 'This hiring plan is completed. Reopen it'],
    ])('refuses a %s plan, also when it was published before', async (planStatus, message) => {
      for (const listings of [[], [listing()]]) {
        const { data, service } = setup({ planStatus, listings });
        await expect(service.publish(ORG, 'plan-1', 'LINKEDIN')).rejects.toThrow(message);
        expect(data.jobPublishing).toHaveLength(listings.length);
        expect(data.hiringPlan[0].status).toBe(planStatus);
      }
    });

    it('makes a plan reopened as a draft active again, with the listing it had', async () => {
      const { data, service } = setup({ listings: [listing()] });
      await service.publish(ORG, 'plan-1', 'LINKEDIN');
      expect(data.hiringPlan[0].status).toBe('ACTIVE');
      expect(data.jobPublishing).toHaveLength(1);
    });

    it('returns the current listing when the channel is already live', async () => {
      const { data, service } = setup({ listings: [listing()] });
      const result = await service.publish(ORG, 'plan-1', 'LINKEDIN');
      expect(data.jobPublishing).toHaveLength(1);
      expect(result.publicUrl).toBe(`${SITE}/jobs/abc123`);
    });

    it.each([
      ['another channel is live', { channel: 'NAUKRI' }],
      ['the earlier listing was removed', { status: 'REMOVED' }],
    ])('makes a new listing when %s', async (_when, overrides) => {
      const { data, service } = setup({ listings: [listing(overrides)] });
      await service.publish(ORG, 'plan-1', 'LINKEDIN');
      expect(data.jobPublishing).toHaveLength(2);
      expect(data.jobPublishing[1].publicSlug).not.toBe('abc123');
    });

    it("cannot publish another organisation's plan", async () => {
      const { data, service } = setup();
      await expect(service.publish(ORG, 'plan-other', 'LINKEDIN')).rejects.toThrow(
        NotFoundException,
      );
      expect(data.jobPublishing).toHaveLength(0);
      expect(data.hiringPlan[1].status).toBe('DRAFT');
    });
  });

  it("lists only the organisation's own listings, with links", async () => {
    const { service } = setup({
      listings: [listing(), listing({ id: 'pub-2', orgId: 'org-2', publicSlug: 'zzz' })],
    });
    await expect(service.findByPlan(ORG, 'plan-1')).resolves.toEqual([
      expect.objectContaining({ id: 'pub-1', publicUrl: `${SITE}/jobs/abc123` }),
    ]);
  });

  describe('unpublish', () => {
    it('marks the listing as removed', async () => {
      const { data, service } = setup({ listings: [listing()] });
      await service.unpublish(ORG, 'pub-1');
      expect(data.jobPublishing[0].status).toBe('REMOVED');
    });

    it("cannot remove another organisation's listing", async () => {
      const { data, service } = setup({ listings: [listing({ orgId: 'org-2' })] });
      await expect(service.unpublish(ORG, 'pub-1')).rejects.toThrow(NotFoundException);
      expect(data.jobPublishing[0].status).toBe('PUBLISHED');
    });
  });
});

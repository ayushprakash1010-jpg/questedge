import { savingClient } from '../../../test/mocks/prisma-rows';
import { PlatformObservabilityController } from '../support/platform-observability.controller';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';

const ORG = 'org-1';
const entry = { action: 'COMP_LOCKED', entityType: 'COMP_REVISION', entityId: 'rev-1' };

function setup(auditLog: any[] = []) {
  const data: Record<string, any[]> = { auditLog };
  const prisma = savingClient(data);
  const service = new AuditService(prisma);
  return { data, prisma, service, controller: new AuditController(service) };
}

describe('AuditService', () => {
  it('saves who did what, and where', async () => {
    const { data, service } = setup();
    const full = { ...entry, orgId: ORG, userId: 'user-1', changes: { a: 1 }, ipAddress: '::1' };
    await service.logSafe(full);
    expect(data.auditLog).toEqual([expect.objectContaining(full)]);
  });

  it.each([{ orgId: ORG }, { userId: 'user-1' }, {}])(
    'skips an entry that cannot be tied to a person in an organisation: %j',
    async (who) => {
      const { data, service } = setup();
      await expect(service.logSafe({ ...entry, ...who })).resolves.toBeNull();
      expect(data.auditLog).toHaveLength(0);
    },
  );

  it('never breaks the action being logged when saving fails', async () => {
    const { prisma, service } = setup();
    prisma.auditLog.create.mockRejectedValue(new Error('database down'));
    const who = { orgId: ORG, userId: 'user-1' };
    await expect(service.logSafe({ ...entry, ...who })).resolves.toBeNull();
    // `log` is for callers that need to know
    await expect(service.log({ ...entry, ...who })).rejects.toThrow('database down');
  });

  describe('findAll', () => {
    const at = (date: string) => new Date(date);
    const rows = () => [
      { id: '1', orgId: ORG, userId: 'u1', createdAt: at('2027-01-01'), ...entry },
      { id: '2', orgId: ORG, userId: 'u2', createdAt: at('2027-01-05'), ...entry, action: 'LOGIN' },
      { id: '3', orgId: 'org-2', userId: 'u1', createdAt: at('2027-01-01'), ...entry },
    ];
    const ids = async (opts?: any) =>
      (await setup(rows()).service.findAll(ORG, opts)).data.map((row) => row.id);

    it("shows only the organisation's own entries", async () => {
      await expect(ids()).resolves.toEqual(['1', '2']);
      await expect(ids({ userId: 'u1' })).resolves.toEqual(['1']);
    });

    it('filters by action and by date', async () => {
      await expect(ids({ action: 'login' })).resolves.toEqual(['2']);
      await expect(ids({ from: '2027-01-03' })).resolves.toEqual(['2']);
    });

    it('includes the whole first and last day of a date range, in India', async () => {
      const { prisma, service } = setup();
      await service.findAll(ORG, { from: '2027-01-01', to: '2027-01-31' });
      expect(prisma.auditLog.findMany.mock.calls[0][0].where.createdAt).toEqual({
        gte: at('2027-01-01T00:00:00+05:30'),
        lte: at('2027-01-31T23:59:59.999+05:30'),
      });
    });

    it('refuses a date it cannot read, before asking the database', async () => {
      const { prisma, service } = setup();
      await expect(service.findAll(ORG, { from: 'abc' })).rejects.toThrow(
        '"from" is not a valid date',
      );
      await expect(service.findAll(ORG, { to: 'abc' })).rejects.toThrow('"to" is not a valid date');
      expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
    });
  });

  it('reads page numbers from the web address and uses the signed-in organisation', async () => {
    const { prisma, controller } = setup();
    const page = await controller.findAll({ user: { orgId: ORG } }, '3', '10');
    expect(prisma.auditLog.findMany.mock.calls[0][0]).toMatchObject({
      where: { orgId: ORG },
      skip: 20,
      take: 10,
      orderBy: { createdAt: 'desc' },
    });
    expect(page.meta).toEqual({ total: 0, page: 3, limit: 10, totalPages: 0 });
  });

  describe.each([
    [undefined, 1, 50],
    ['', 1, 50],
    ['abc', 1, 50],
    ['NaN', 1, 50],
    ['0', 1, 1],
    ['-5', 1, 1],
    ['2', 2, 2],
  ])('when the web address has page and limit %j', (text, page, limit) => {
    it('asks the database for a real page', async () => {
      const { prisma, controller } = setup();
      const { meta } = await controller.findAll({ user: { orgId: ORG } }, text, text);
      expect(meta).toMatchObject({ page, limit });
      expect(prisma.auditLog.findMany.mock.calls[0][0]).toMatchObject({
        skip: (page - 1) * limit,
        take: limit,
      });
    });

    it('does the same in the support portal', async () => {
      const service = { listPlatformAuditLog: jest.fn() };
      const support = new PlatformObservabilityController(service as any);
      await support.listPlatformAuditLog(text, text);
      expect(service.listPlatformAuditLog.mock.calls[0][0]).toMatchObject({ page, limit });
    });
  });

  it('keeps very large page numbers within what the database accepts', async () => {
    const { prisma, controller } = setup();
    const huge = '99999999999999999999';
    await controller.findAll({ user: { orgId: ORG } }, huge, huge);
    const { skip, take } = prisma.auditLog.findMany.mock.calls[0][0];
    expect(skip).toBeLessThan(2 ** 31);
    expect(take).toBe(1000);
  });
});

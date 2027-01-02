import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { CompRevisionsService } from './comp-revisions.service';

const ORG = 'org-1';
const CYCLE = 'cycle-1';

const revision = (overrides: Record<string, unknown> = {}) => ({
  id: 'rev-1',
  orgId: ORG,
  cycleId: CYCLE,
  employeeId: 'emp-1',
  employee: { id: 'emp-1', name: 'Asha Rao', email: 'asha@example.com' },
  currentFixed: 1000000,
  currentVariable: 100000,
  computedHikePct: 10,
  computedHikeINR: 100000,
  computedBonusINR: 0,
  finalHikePct: 10,
  finalHikeINR: 100000,
  finalBonusINR: 0,
  newFixed: 1100000,
  newVariable: 110000,
  rating: 4,
  approvalChain: [],
  letterStatus: 'PENDING',
  letterUrl: null,
  oneOnOneAt: null,
  effectiveDate: new Date('2027-04-01'),
  status: 'DRAFT',
  ...overrides,
});

function setup(own: any[] = [revision()], more: Record<string, any[]> = {}) {
  const cycle = { id: CYCLE, orgId: ORG };
  const data: Record<string, any[]> = {
    compensationRevision: [...own, revision({ id: 'rev-other', orgId: 'org-2' })],
    // HR assigned manager-1 as the reviewer of emp-1, and as the skip-level reviewer of emp-2
    appraisalAssessment: [
      { id: 'a-1', type: 'MANAGER', managerId: 'manager-1', employeeId: 'emp-1', cycle },
      { id: 'a-2', type: 'SKIP_LEVEL', managerId: 'manager-1', employeeId: 'emp-2', cycle },
    ],
    organization: [{ id: ORG, name: 'Acme' }],
    user: [{ id: 'hr-1', orgId: ORG, role: 'HR', isActive: true, isPlatformOnly: false }],
    ...more,
  };
  const render = {
    uploadHtml: jest.fn(async (_key: string, _html: string) => undefined),
    signedUrl: jest.fn(async (key: string) => `https://files.example.com/${key}`),
  };
  const email = { sendNotificationEmail: jest.fn(async (..._args: any[]) => undefined) };
  const service = new CompRevisionsService(savingClient(data), render as any, email as any);
  const saved = () => data.compensationRevision.find((r) => r.id === 'rev-1')!;
  return { data, render, email, service, saved };
}

describe('CompRevisionsService', () => {
  it.each<[string, (service: CompRevisionsService) => Promise<unknown>]>([
    ['read it', (s) => s.findOneForActor(ORG, 'rev-other', 'hr-1', Role.HR)],
    ['override it', (s) => s.override(ORG, 'rev-other', 'hr-1', { overrideReason: 'reason' }, Role.HR)],
    ['submit it', (s) => s.submitToApproval(ORG, 'rev-other', 'hr-1', Role.HR)],
    ['approve it', (s) => s.act(ORG, 'rev-other', 'hr-1', Role.ADMIN, 'APPROVE')],
    ['lock it', (s) => s.lock(ORG, 'rev-other')],
    ['write its letter', (s) => s.generateLetter(ORG, 'rev-other')],
    ['open its letter', (s) => s.getLetterUrl(ORG, 'rev-other', 'hr-1', Role.ADMIN)],
    ['log its 1-on-1', (s) => s.markOneOnOne(ORG, 'rev-other', 'hr-1', Role.HR)],
    ['deliver it', (s) => s.deliver(ORG, 'rev-other')],
    ['acknowledge it', (s) => s.acknowledge(ORG, 'rev-other', 'emp-1')],
  ])("another organisation's revision: cannot %s", async (_what, act) => {
    const { data, render, email, service } = setup();
    const before = JSON.stringify(data);
    await expect(act(service)).rejects.toThrow(NotFoundException);
    expect(JSON.stringify(data)).toBe(before);
    expect(render.uploadHtml).not.toHaveBeenCalled();
    expect(email.sendNotificationEmail).not.toHaveBeenCalled();
  });

  describe('what a hiring manager may see', () => {
    const revisions = ['emp-1', 'emp-2', 'emp-3', 'manager-1'].map((employeeId, i) =>
      revision({ id: `rev-${i + 1}`, employeeId }),
    );
    const read = (id: string, userId = 'manager-1') =>
      setup(revisions).service.findOneForActor(ORG, id, userId, Role.HIRING_MANAGER);

    it('the people HR assigned to them, as manager or skip-level manager', async () => {
      await expect(read('rev-1')).resolves.toMatchObject({ employeeId: 'emp-1' });
      await expect(read('rev-2')).resolves.toMatchObject({ employeeId: 'emp-2' });
    });

    it('not other employees', async () => {
      await expect(read('rev-3')).rejects.toThrow(ForbiddenException);
      await expect(read('rev-1', 'manager-2')).rejects.toThrow(ForbiddenException);
    });

    it('nobody extra by setting a goal or starting a self-assessment for them', async () => {
      const link = { managerId: 'manager-1', employeeId: 'emp-3', cycle: { id: CYCLE, orgId: ORG } };
      const { service } = setup(revisions, {
        goal: [{ id: 'g-1', ...link }],
        appraisalAssessment: [{ id: 'a-3', type: 'SELF', ...link }],
      });
      await expect(
        service.findOneForActor(ORG, 'rev-3', 'manager-1', Role.HIRING_MANAGER),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.list(ORG, { cycleId: CYCLE, managerUserId: 'manager-1' }),
      ).resolves.toEqual([]);
    });

    it('not their own pay, even when they are their own reviewer', async () => {
      const cycle = { id: CYCLE, orgId: ORG };
      const own = { type: 'MANAGER', managerId: 'manager-1', employeeId: 'manager-1', cycle };
      const { service } = setup(revisions, { appraisalAssessment: [{ id: 'a-1', ...own }] });
      await expect(
        service.findOneForActor(ORG, 'rev-4', 'manager-1', Role.HIRING_MANAGER),
      ).rejects.toThrow('your own compensation');
    });

    it('does not count a report from another cycle or organisation', async () => {
      for (const cycle of [{ id: 'cycle-old', orgId: ORG }, { id: CYCLE, orgId: 'org-2' }]) {
        const review = { type: 'MANAGER', managerId: 'manager-1', employeeId: 'emp-3', cycle };
        const { service } = setup(revisions, { appraisalAssessment: [{ id: 'a-1', ...review }] });
        await expect(
          service.findOneForActor(ORG, 'rev-3', 'manager-1', Role.HIRING_MANAGER),
        ).rejects.toThrow(ForbiddenException);
      }
    });

    it('a list with only their reports in it', async () => {
      const { service } = setup(revisions);
      const ids = async (managerUserId?: string) =>
        (await service.list(ORG, { cycleId: CYCLE, managerUserId })).map((r) => r.id);
      await expect(ids('manager-1')).resolves.toEqual(['rev-1', 'rev-2']);
      await expect(ids('manager-2')).resolves.toEqual([]);
      await expect(ids()).resolves.toHaveLength(4);
    });

    it('no changes to people they do not manage', async () => {
      const { data, service } = setup(revisions);
      const before = JSON.stringify(data);
      const who = ['manager-1', Role.HIRING_MANAGER] as const;
      const dto = { finalHikePct: 50, overrideReason: 'because' };
      for (const attempt of [
        service.override(ORG, 'rev-3', who[0], dto, who[1]),
        service.submitToApproval(ORG, 'rev-3', ...who),
        service.act(ORG, 'rev-3', ...who, 'APPROVE'),
        service.markOneOnOne(ORG, 'rev-3', ...who),
      ]) {
        await expect(attempt).rejects.toThrow(ForbiddenException);
      }
      expect(JSON.stringify(data)).toBe(before);
    });
  });

  describe('override', () => {
    const override = async (dto: any, overrides = {}) => {
      const world = setup([revision(overrides)]);
      await world.service.override(
        ORG,
        'rev-1',
        'hr-1',
        { overrideReason: 'market rate', ...dto },
        Role.HR,
      );
      return world.saved();
    };

    it('works out the amount from a percentage', async () => {
      await expect(override({ finalHikePct: 12.5 })).resolves.toMatchObject({
        finalHikePct: 12.5,
        finalHikeINR: 125000,
        newFixed: 1125000,
        overrideReason: 'market rate',
      });
    });

    it('works out the percentage from an amount', async () => {
      await expect(override({ finalHikeINR: 33333 })).resolves.toMatchObject({
        finalHikePct: 3.33,
        finalHikeINR: 33333,
        newFixed: 1033333,
      });
    });

    it('uses the percentage when both are sent', async () => {
      await expect(override({ finalHikePct: 1, finalHikeINR: 999999 })).resolves.toMatchObject({
        finalHikeINR: 10000,
      });
    });

    it('can change only the bonus, or remove a hike', async () => {
      await expect(override({ finalBonusINR: 5000 })).resolves.toMatchObject({
        finalBonusINR: 5000,
        finalHikePct: 10,
        newFixed: 1100000,
      });
      await expect(override({ finalHikePct: 0 })).resolves.toMatchObject({ newFixed: 1000000 });
    });

    it('does not divide by zero when there is no current pay', async () => {
      await expect(override({ finalHikeINR: 100 }, { currentFixed: 0 })).resolves.toMatchObject({
        finalHikePct: 0,
        newFixed: 100,
      });
    });

    it('needs a real reason', async () => {
      for (const overrideReason of ['', 'ok', undefined]) {
        await expect(override({ overrideReason })).rejects.toThrow('overrideReason is required');
      }
    });

    it.each(['APPROVED', 'LOCKED', 'COMMUNICATED'])(
      'refuses once the revision is %s, also for an admin',
      async (status) => {
        const { service, saved } = setup([revision({ status })]);
        await expect(
          service.override(
            ORG,
            'rev-1',
            'hr-1',
            { finalHikePct: 50, overrideReason: 'market rate' },
            Role.ADMIN,
          ),
        ).rejects.toThrow(`Revision is ${status}`);
        expect(saved()).toMatchObject({ finalHikePct: 10, newFixed: 1100000 });
      },
    );

    describe('during approval', () => {
      const approved = { level: 'MANAGER_REVIEW', action: 'APPROVE', actorUserId: 'manager-1' };
      const during = (status: string, dto: any) =>
        override(dto, { status, approvalChain: [approved] });

      it.each(['DIRECTOR_APPROVAL', 'CHRO_APPROVAL', 'CEO_APPROVAL'])(
        'starts approval again when the amount changes at %s, and records why',
        async (status) => {
          for (const dto of [{ finalHikePct: 20 }, { finalHikeINR: 1 }, { finalBonusINR: 5000 }]) {
            await expect(during(status, dto)).resolves.toMatchObject({
              status: 'MANAGER_REVIEW',
              approvalChain: [
                approved,
                { level: status, action: 'CHANGE', actorUserId: 'hr-1', comment: 'market rate' },
              ],
            });
          }
        },
      );

      it('keeps the approvals when the amount stays the same', async () => {
        for (const dto of [{}, { finalHikePct: 10 }, { finalHikeINR: 100000.001, finalBonusINR: 0 }]) {
          await expect(during('CEO_APPROVAL', dto)).resolves.toMatchObject({
            status: 'CEO_APPROVAL',
            approvalChain: [approved],
            overrideReason: 'market rate',
          });
        }
      });

      it.each(['DRAFT', 'MANAGER_REVIEW'])('has nothing to start again at %s', async (status) => {
        const saved = await override({ finalHikePct: 20 }, { status });
        expect(saved).toMatchObject({ status, finalHikePct: 20, approvalChain: [] });
      });

      it('needs every level again before the new amount is final', async () => {
        const { service, saved } = setup([revision({ status: 'CEO_APPROVAL' })]);
        const dto = { finalHikePct: 20, overrideReason: 'market rate' };
        await service.override(ORG, 'rev-1', 'manager-1', dto, Role.HIRING_MANAGER);
        for (const next of ['DIRECTOR_APPROVAL', 'CHRO_APPROVAL', 'CEO_APPROVAL', 'APPROVED']) {
          await service.act(ORG, 'rev-1', 'hr-1', Role.HR, 'APPROVE');
          expect(saved().status).toBe(next);
        }
        expect(saved().newFixed).toBe(1200000);
      });
    });
  });

  describe('approval', () => {
    it('goes through every level in order and records each step', async () => {
      const { service, saved } = setup();
      await service.submitToApproval(ORG, 'rev-1', 'manager-1', Role.HIRING_MANAGER);
      const seen = [saved().status];
      await service.act(ORG, 'rev-1', 'manager-1', Role.HIRING_MANAGER, 'APPROVE', 'agreed');
      seen.push(saved().status);
      for (let i = 0; i < 3; i++) {
        await service.act(ORG, 'rev-1', 'hr-1', Role.HR, 'APPROVE');
        seen.push(saved().status);
      }
      expect(seen).toEqual([
        'MANAGER_REVIEW',
        'DIRECTOR_APPROVAL',
        'CHRO_APPROVAL',
        'CEO_APPROVAL',
        'APPROVED',
      ]);
      expect(saved().approvalChain).toHaveLength(4);
      expect(saved().approvalChain[0]).toMatchObject({
        level: 'MANAGER_REVIEW',
        action: 'APPROVE',
        actorUserId: 'manager-1',
        comment: 'agreed',
      });
    });

    describe("an HR user's own pay", () => {
      const act = async (others: any[], action: 'APPROVE' | 'REJECT' = 'APPROVE') => {
        const world = setup([revision({ employeeId: 'hr-1', status: 'CEO_APPROVAL' })]);
        world.data.user.push(
          ...others.map((other, i) => ({
            id: `user-${i}`,
            orgId: ORG,
            role: 'HR',
            isActive: true,
            isPlatformOnly: false,
            ...other,
          })),
        );
        await world.service.act(ORG, 'rev-1', 'hr-1', Role.HR, action);
        return world.saved().status;
      };

      it.each(['ADMIN', 'HR'])('is for another %s user to approve', async (role) => {
        await expect(act([{ role }])).rejects.toThrow('Another ADMIN or HR user');
        await expect(act([{ role }], 'REJECT')).rejects.toThrow('Another ADMIN or HR user');
      });

      it.each([
        ['there is nobody else', []],
        ['the others have left', [{ isActive: false }]],
        ['the others are not ADMIN or HR', [{ role: 'HIRING_MANAGER' }]],
        ['the others are in another organisation', [{ orgId: 'org-2' }]],
        ['the others are support staff', [{ isPlatformOnly: true }]],
      ])('can be approved by them when %s', async (_when, others) => {
        await expect(act(others)).resolves.toBe('APPROVED');
      });
    });

    it('sends a rejected revision back to draft, keeping the record', async () => {
      const { service, saved } = setup([revision({ status: 'CHRO_APPROVAL' })]);
      await service.act(ORG, 'rev-1', 'hr-1', Role.HR, 'REJECT', 'too high');
      expect(saved()).toMatchObject({
        status: 'DRAFT',
        approvalChain: [{ level: 'CHRO_APPROVAL', action: 'REJECT', comment: 'too high' }],
      });
    });

    it.each(['DIRECTOR_APPROVAL', 'CHRO_APPROVAL', 'CEO_APPROVAL'])(
      'does not let a hiring manager approve at %s',
      async (status) => {
        const { service, saved } = setup([revision({ status })]);
        await expect(
          service.act(ORG, 'rev-1', 'manager-1', Role.HIRING_MANAGER, 'APPROVE'),
        ).rejects.toThrow(ForbiddenException);
        expect(saved().status).toBe(status);
      },
    );

    it.each(['DRAFT', 'APPROVED', 'LOCKED', 'COMMUNICATED'])(
      'cannot approve a %s revision',
      async (status) => {
        const { service } = setup([revision({ status })]);
        await expect(service.act(ORG, 'rev-1', 'hr-1', Role.HR, 'APPROVE')).rejects.toThrow(
          'not in an approval state',
        );
      },
    );

    it('submits only drafts and locks only approved revisions', async () => {
      const at = (status: string) => setup([revision({ status })]);
      await expect(
        at('APPROVED').service.submitToApproval(ORG, 'rev-1', 'hr-1', Role.HR),
      ).rejects.toThrow('Only DRAFT');
      await expect(at('CEO_APPROVAL').service.lock(ORG, 'rev-1')).rejects.toThrow('Only APPROVED');
      const approved = at('APPROVED');
      await approved.service.lock(ORG, 'rev-1');
      expect(approved.saved().status).toBe('LOCKED');
    });
  });

  describe('pay letter', () => {
    it('is only written for a locked revision', async () => {
      const { render, service } = setup([revision({ status: 'APPROVED' })]);
      await expect(service.generateLetter(ORG, 'rev-1')).rejects.toThrow('Only LOCKED');
      expect(render.uploadHtml).not.toHaveBeenCalled();
    });

    it('shows the new pay, and treats names and notes as plain text', async () => {
      const { render, service, saved } = setup([
        revision({
          status: 'LOCKED',
          finalBonusINR: 25000,
          managerComment: '<script>alert(1)</script>',
          employee: { id: 'emp-1', name: 'Asha <b>Rao</b>', email: 'asha@example.com' },
        }),
      ]);
      await service.generateLetter(ORG, 'rev-1');

      const [key, html] = render.uploadHtml.mock.calls[0];
      expect(key).toBe(`comp/${ORG}/rev-1/letter.html`);
      expect(html).toContain('INR 11,00,000');
      expect(html).toContain('10% increment');
      expect(html).toContain('INR 25,000');
      expect(html).toContain('2027-04-01');
      expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(html).not.toContain('Asha <b>');
      expect(saved()).toMatchObject({ letterStatus: 'RENDERED', letterUrl: key });
    });

    it('leaves out the bonus line when there is no bonus', async () => {
      const { render, service } = setup([revision({ status: 'LOCKED' })]);
      await service.generateLetter(ORG, 'rev-1');
      expect(render.uploadHtml.mock.calls[0][1]).not.toContain('Performance Bonus');
    });

    it('can be opened by the employee, HR and their manager only', async () => {
      const { service } = setup([
        revision({ letterUrl: 'comp/letter.html', letterStatus: 'DELIVERED' }),
      ]);
      const open = (userId: string, role: Role) => service.getLetterUrl(ORG, 'rev-1', userId, role);
      const link = { url: 'https://files.example.com/comp/letter.html' };
      await expect(open('emp-1', Role.VIEWER)).resolves.toEqual(link);
      await expect(open('hr-1', Role.HR)).resolves.toEqual(link);
      await expect(open('manager-1', Role.HIRING_MANAGER)).resolves.toEqual(link);
      await expect(open('emp-3', Role.VIEWER)).rejects.toThrow(ForbiddenException);
      await expect(open('manager-2', Role.HIRING_MANAGER)).rejects.toThrow(ForbiddenException);
    });

    it('says so when there is no letter yet', async () => {
      await expect(
        setup().service.getLetterUrl(ORG, 'rev-1', 'emp-1', Role.VIEWER),
      ).rejects.toThrow('not available yet');
    });

    it('stays closed to the employee until it is delivered', async () => {
      const { service, saved } = setup([revision({ status: 'LOCKED' })]);
      await service.generateLetter(ORG, 'rev-1');
      const open = (userId: string, role: Role) => service.getLetterUrl(ORG, 'rev-1', userId, role);
      const notYet = async () => {
        await expect(open('emp-1', Role.VIEWER)).rejects.toThrow('not available yet');
        await expect(service.acknowledge(ORG, 'rev-1', 'emp-1')).rejects.toThrow('not available yet');
        expect(saved()).toMatchObject({ letterStatus: 'RENDERED' });
      };

      await notYet();
      // HR and the manager can prepare for the 1-on-1
      await expect(open('hr-1', Role.HR)).resolves.toHaveProperty('url');
      await expect(open('manager-1', Role.HIRING_MANAGER)).resolves.toHaveProperty('url');
      await service.markOneOnOne(ORG, 'rev-1', 'manager-1', Role.HIRING_MANAGER);
      await notYet();

      await service.deliver(ORG, 'rev-1');
      await expect(open('emp-1', Role.VIEWER)).resolves.toHaveProperty('url');
      await service.acknowledge(ORG, 'rev-1', 'emp-1');
      await expect(open('emp-1', Role.VIEWER)).resolves.toHaveProperty('url');
    });

    it('keeps the first acknowledgement when it is sent twice', async () => {
      const acknowledgedAt = new Date('2027-04-02');
      const { service, saved } = setup([
        revision({ status: 'COMMUNICATED', letterStatus: 'ACKNOWLEDGED', acknowledgedAt }),
      ]);
      await service.acknowledge(ORG, 'rev-1', 'emp-1');
      expect(saved().acknowledgedAt).toBe(acknowledgedAt);
    });

    it('is not delivered before the 1-on-1 or before it is written', async () => {
      const ready = { status: 'LOCKED', letterStatus: 'RENDERED', oneOnOneAt: new Date() };
      for (const missing of [{ oneOnOneAt: null }, { letterStatus: 'PENDING' }]) {
        const { email, service, saved } = setup([revision({ ...ready, ...missing })]);
        await expect(service.deliver(ORG, 'rev-1')).rejects.toThrow(BadRequestException);
        expect(saved().status).toBe('LOCKED');
        expect(email.sendNotificationEmail).not.toHaveBeenCalled();
      }
    });

    it('is delivered with an email that does not mention amounts', async () => {
      const { email, service, saved } = setup([
        revision({ status: 'LOCKED', letterStatus: 'RENDERED' }),
      ]);
      await service.markOneOnOne(ORG, 'rev-1', 'manager-1', Role.HIRING_MANAGER);
      await service.deliver(ORG, 'rev-1');
      expect(saved()).toMatchObject({
        status: 'COMMUNICATED',
        letterStatus: 'DELIVERED',
        letterIssuedAt: expect.any(Date),
      });
      expect(email.sendNotificationEmail).toHaveBeenCalledTimes(1);
      const [to, ...text] = email.sendNotificationEmail.mock.calls[0];
      expect(to).toBe('asha@example.com');
      expect(text.join(' ')).not.toMatch(/INR|11,00,000|1100000/);
    });

    it('can only be acknowledged by the employee', async () => {
      const { service, saved } = setup([revision({ letterStatus: 'DELIVERED' })]);
      await expect(service.acknowledge(ORG, 'rev-1', 'hr-1')).rejects.toThrow('Only the employee');
      expect(saved().letterStatus).toBe('DELIVERED');
      await service.acknowledge(ORG, 'rev-1', 'emp-1');
      expect(saved()).toMatchObject({
        letterStatus: 'ACKNOWLEDGED',
        acknowledgedAt: expect.any(Date),
      });
    });
  });

  describe('varianceReport', () => {
    const budget = { id: 'b-1', orgId: ORG, cycleId: CYCLE, hikePoolINR: 500000, bonusPoolINR: 1 };

    it('compares final pay with what the matrix suggested', async () => {
      const { service } = setup(
        [
          revision(),
          // 10% suggested, 15% given
          revision({ id: 'rev-2', finalHikePct: 15, finalHikeINR: 150000, newFixed: 1150000, rating: 4.6 }),
          revision({ id: 'rev-3', cycleId: 'cycle-old' }),
        ],
        { appraisalBudget: [budget] },
      );
      await expect(service.varianceReport(ORG, CYCLE)).resolves.toEqual({
        budget: { hikePoolINR: 500000, bonusPoolINR: 1 },
        totals: {
          computedHike: 200000,
          finalHike: 250000,
          computedBonus: 0,
          finalBonus: 0,
          conformantCount: 1,
        },
        conformancePct: 50,
        distributionByRating: { '4': 1, '5': 1 },
        annualisedWageBillIncrease: 250000,
      });
    });

    it('handles a cycle with no revisions, and one with no budget', async () => {
      const { service } = setup([], { appraisalBudget: [budget] });
      await expect(service.varianceReport(ORG, CYCLE)).resolves.toMatchObject({ conformancePct: 0 });
      await expect(service.varianceReport(ORG, 'cycle-old')).rejects.toThrow(NotFoundException);
    });
  });

  describe('payrollExport', () => {
    const named = (name: string) => ({ id: 'emp-1', name, email: 'asha@example.com' });
    const world = () =>
      setup([
        revision({ status: 'LOCKED', employee: named('Rao, "Asha"') }),
        revision({ id: 'rev-2', status: 'COMMUNICATED', employee: named('=cmd()') }),
        revision({ id: 'rev-3', status: 'APPROVED' }),
        revision({ id: 'rev-4', status: 'LOCKED', cycleId: 'cycle-old' }),
      ]);

    it('includes only final revisions from this cycle and organisation', async () => {
      await expect(world().service.payrollExport(ORG, CYCLE, 'keka')).resolves.toMatchObject({
        rowCount: 2,
      });
    });

    it('quotes awkward names and stops a name running as a formula', async () => {
      const { rows } = await world().service.payrollExport(ORG, CYCLE, 'csv');
      const lines = (rows as string).split('\n');
      expect(lines[0]).toBe(
        'employeeId,employeeEmail,employeeName,oldFixed,newFixed,oldVariable,newVariable,oneTimeBonus,effectiveDate',
      );
      expect(lines[1]).toContain('"Rao, ""Asha"""');
      expect(lines[2]).toContain(",'=cmd(),");
    });

    it.each([
      ['keka', { EmployeeID: 'emp-1', BasicNew: 1100000, EffectiveDate: '2027-04-01' }],
      ['darwinbox', { emp_id: 'emp-1', new_fixed: 1100000, effective_date: '2027-04-01' }],
      ['zinghr', { EmployeeCode: 'emp-1', NewFixedCTC: 1100000, EffectiveDate: '2027-04-01' }],
    ] as const)('uses the column names %s expects', async (format, row) => {
      const { rows } = await world().service.payrollExport(ORG, CYCLE, format);
      expect((rows as any[])[0]).toMatchObject(row);
    });

    it('gives the same fingerprint for the same data, and an empty file for none', async () => {
      const a = await world().service.payrollExport(ORG, CYCLE, 'csv');
      const b = await world().service.payrollExport(ORG, CYCLE, 'keka');
      expect(a.hash).toBe(b.hash);
      await expect(setup([]).service.payrollExport(ORG, CYCLE, 'csv')).resolves.toMatchObject({
        rowCount: 0,
        rows: '',
      });
    });
  });
});

import { NotFoundException } from '@nestjs/common';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { CompensationService } from './compensation.service';

const ORG = 'org-1';

function setup() {
  const data: Record<string, any[]> = {
    compensation: [
      { id: 'comp-1', orgId: ORG, fixedAnnual: 1000000, joiningBonus: 50000, currency: 'INR' },
      { id: 'comp-other', orgId: 'org-2', fixedAnnual: 2000000 },
    ],
  };
  return { data, service: new CompensationService(savingClient(data)) };
}

describe('CompensationService', () => {
  it("cannot read or change another organisation's pay", async () => {
    const { data, service } = setup();
    await expect(service.findOne(ORG, 'comp-other')).rejects.toThrow(NotFoundException);
    await expect(service.update(ORG, 'comp-other', { fixedAnnual: 1 })).rejects.toThrow(
      NotFoundException,
    );
    expect(data.compensation[1].fixedAnnual).toBe(2000000);
  });

  it('fills in zeros and rupees for anything left out', async () => {
    const { data, service } = setup();
    await service.create(ORG, { fixedAnnual: 1200000 });
    expect(data.compensation.at(-1)).toMatchObject({
      orgId: ORG,
      fixedAnnual: 1200000,
      variableAnnual: 0,
      joiningBonus: 0,
      retentionBonus: 0,
      esopUnits: 0,
      breakup: {},
      currency: 'INR',
    });
  });

  it('changes only what was sent, and lets a bonus be set back to zero', async () => {
    const { data, service } = setup();
    await service.update(ORG, 'comp-1', { joiningBonus: 0 });
    expect(data.compensation[0]).toEqual({
      id: 'comp-1',
      orgId: ORG,
      fixedAnnual: 1000000,
      joiningBonus: 0,
      currency: 'INR',
    });
  });

  describe('computeCtcSummary', () => {
    const { service } = setup();
    const summary = (fixedAnnual: number, rest = {}) =>
      service.computeCtcSummary({
        fixedAnnual,
        variableAnnual: 0,
        joiningBonus: 0,
        retentionBonus: 0,
        ...rest,
      });

    it('adds up every part of the pay', () => {
      const parts = { variableAnnual: 200, joiningBonus: 30, retentionBonus: 4 };
      expect(summary(1000, parts).annualGross).toBe(1234);
    });

    it.each([
      [300000, '0%'],
      [300001, '5%'],
      [600001, '10%'],
      [900001, '15%'],
      [1200001, '20%'],
      [1500000, '20%'],
      [1500001, '30%'],
    ])('hints at the slab for %i', (gross, slab) => {
      expect(summary(gross).indiaSlabHint).toBe(slab);
    });

    it('says the slab is only a hint', () => {
      expect(summary(1).disclaimer).toMatch(/hint only/i);
    });
  });
});

import { savingClient } from '../../../test/mocks/prisma-rows';
import { CompAllocatorService } from './comp-allocator.service';

const ORG = 'org-1';
const CYCLE = 'cycle-1';

describe('CompAllocatorService.allocate', () => {
  const allocateWith = async (status: string) => {
    const revision = {
      id: 'rev-1',
      orgId: ORG,
      cycleId: CYCLE,
      employeeId: 'emp-1',
      currentFixed: 1000000,
      currentVariable: 0,
      finalHikePct: 3,
      newFixed: 1030000,
      status,
    };
    const review = { type: 'MANAGER', status: 'FINALISED', finalRating: 5, employeeId: 'emp-1' };
    const data: Record<string, any[]> = {
      appraisalBudget: [
        {
          id: 'budget-1',
          orgId: ORG,
          cycleId: CYCLE,
          hikePoolINR: 1000000,
          bonusPoolINR: 0,
          matrix: { '5': 10 },
          bonusMatrix: {},
          splits: [],
          marketCorrection: [],
          retentionRules: [],
          hikeCapPct: 50,
        },
      ],
      appraisalAssessment: [
        { id: 'a-1', cycleId: CYCLE, cycle: { id: CYCLE, orgId: ORG }, ...review },
      ],
      compensationRevision: [{ ...revision }],
    };
    await new CompAllocatorService(savingClient(data)).allocate(ORG, CYCLE);
    return { before: revision, after: data.compensationRevision[0] };
  };

  it.each(['LOCKED', 'COMMUNICATED'])('leaves a %s revision as it is', async (status) => {
    const { before, after } = await allocateWith(status);
    expect(after).toEqual(before);
  });

  it.each(['DRAFT', 'APPROVED'])(
    'works out a %s revision again, as a draft that needs approval',
    async (status) => {
      const { after } = await allocateWith(status);
      expect(after).toMatchObject({ status: 'DRAFT', finalHikePct: 10, newFixed: 1100000 });
    },
  );
});

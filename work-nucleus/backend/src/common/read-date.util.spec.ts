import { BadRequestException } from '@nestjs/common';
import { BgvController } from '../modules/bgv/bgv.controller';
import { PlatformObservabilityService } from '../modules/support/platform-observability.service';
import { readDate } from './read-date.util';

describe('readDate', () => {
  it('reads a plain date as that whole day in India', () => {
    expect(readDate('2027-01-02', 'from')).toEqual(new Date('2027-01-01T18:30:00.000Z'));
    expect(readDate('2027-01-02', 'to')).toEqual(new Date('2027-01-02T18:29:59.999Z'));
  });

  it('keeps an exact time', () => {
    for (const name of ['from', 'to'] as const) {
      expect(readDate('2027-01-02T10:15:00.000Z', name)).toEqual(new Date('2027-01-02T10:15:00Z'));
    }
  });

  it.each([undefined, ''])('has no limit for %j', (text) => {
    expect(readDate(text, 'from')).toBeUndefined();
  });

  it.each(['abc', '2027-13-01', '20277-01-02', '+275760-09-13', '0000-01-01', '2027-01-02,2027-01-03'])(
    'says which date is wrong for %j',
    (text) => {
      expect(() => readDate(text, 'from')).toThrow(new BadRequestException('"from" is not a valid date'));
      expect(() => readDate(text, 'to')).toThrow(new BadRequestException('"to" is not a valid date'));
    },
  );
});

describe.each([
  ['listAiCallLogs', 'aiCallLog'],
  ['listPlatformAuditLog', 'auditLog'],
  ['listPlatformSecurityLog', 'securityLog'],
] as const)('support portal: %s', (method, table) => {
  const setup = () => {
    const findMany = jest.fn(async (_query: any) => []);
    const prisma = {
      [table]: { findMany, count: async () => 0 },
      $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
    };
    return { findMany, service: new PlatformObservabilityService(prisma as any) };
  };

  it('includes both days of the range', async () => {
    const { findMany, service } = setup();
    await service[method]({ from: '2027-01-02', to: '2027-01-02' });
    expect(findMany.mock.calls[0][0].where.createdAt).toEqual({
      gte: new Date('2027-01-02T00:00:00+05:30'),
      lte: new Date('2027-01-02T23:59:59.999+05:30'),
    });
  });

  it('refuses a date it cannot read, before asking the database', async () => {
    const { findMany, service } = setup();
    await expect(service[method]({ from: 'abc' })).rejects.toThrow('"from" is not a valid date');
    await expect(service[method]({ to: 'abc' })).rejects.toThrow('"to" is not a valid date');
    expect(findMany).not.toHaveBeenCalled();
  });
});

it('background check costs: keeps the exact start the screen sends, and refuses a bad date', () => {
  const costReport = jest.fn();
  const controller = new BgvController({ costReport } as any);
  void controller.cost('org-1', '2027-01-02T10:15:00.000Z');
  expect(costReport).toHaveBeenCalledWith('org-1', {
    from: new Date('2027-01-02T10:15:00.000Z'),
    to: undefined,
  });
  expect(() => controller.cost('org-1', undefined, 'abc')).toThrow('"to" is not a valid date');
});

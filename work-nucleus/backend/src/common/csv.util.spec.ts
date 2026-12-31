import { CompRevisionsService } from '../modules/comp-revisions/comp-revisions.service';
import { PlatformObservabilityController } from '../modules/support/platform-observability.controller';
import { PlatformUsersController } from '../modules/support/platform-users.controller';
import { SupportController } from '../modules/support/support.controller';
import { csvCell, csvText } from './csv.util';

describe('csv cells', () => {
  it.each(['=1+1', '+1+1', '-1+1', '@SUM(A1)', '\t=1+1', '\r=1+1'])(
    'keeps %j as text instead of a formula',
    (value) => {
      expect(csvText(value)).toBe(`'${value}`);
      expect(csvCell(value)).toBe(`"'${value}"`);
    },
  );

  it('only quotes other values', () => {
    expect(csvCell('Asha "AR" Rao, Pune')).toBe('"Asha ""AR"" Rao, Pune"');
    expect(csvCell(-500)).toBe('"-500"');
    expect(csvCell(0)).toBe('"0"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(undefined)).toBe('""');
  });
});

describe('CSV exports', () => {
  const name = '=HYPERLINK("https://example.com","Open")';
  const row = { id: 'row-1', name, createdAt: '2026-01-01', user: { name } };
  const response = () => ({ setHeader: jest.fn(), send: jest.fn() });

  const exports: Record<string, () => Promise<string>> = {
    users: async () => {
      const res = response();
      const controller = new PlatformUsersController({ exportUsers: async () => [row] } as any);
      await controller.exportUsers(undefined, undefined, undefined, undefined, undefined, res as any);
      return res.send.mock.calls[0][0];
    },
    organizations: async () => {
      const res = response();
      const service = { getOrganizations: async () => ({ data: [row] }) };
      await new SupportController(service as any).exportOrganizations('', '', res as any);
      return res.send.mock.calls[0][0];
    },
    'audit log': async () => {
      const res = response();
      const service = { listPlatformAuditLog: async () => ({ data: [row] }) };
      const controller: any = new PlatformObservabilityController(service as any);
      await controller.exportAuditLogCsv(...Array(6).fill(undefined), res);
      return res.send.mock.calls[0][0];
    },
    payroll: async () => {
      const revision = {
        employeeId: 'emp-1',
        employee: { name, email: 'asha@example.com' },
        finalBonusINR: -500,
        effectiveDate: new Date('2026-04-01'),
      };
      const prisma = { compensationRevision: { findMany: async () => [revision] } };
      const service = new CompRevisionsService(prisma as any, {} as any);
      return (await service.payrollExport('org-1', 'cycle-1', 'csv')).rows as string;
    },
  };

  it.each(Object.keys(exports))('%s: a name cannot run as a formula', async (key) => {
    const csv = await exports[key]();
    expect(csv).toContain(`"'=HYPERLINK(""https://example.com"",""Open"")"`);
    expect(csv).not.toMatch(/(^|,)"?=/m);
  });

  it('payroll: negative amounts stay numbers', async () => {
    expect(await exports.payroll()).toContain(',-500,2026-04-01');
  });
});

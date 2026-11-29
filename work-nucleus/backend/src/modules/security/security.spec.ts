import { createHash } from 'crypto';
import { SecurityService } from './security.service';

/**
 * Unit-level coverage of the chain logic without spinning up Prisma.
 * Mirrors the hash recipe used in SecurityService.append().
 */
describe('security log hash chain', () => {
  function chainHash(prev: string | null, body: string): string {
    return createHash('sha256')
      .update((prev ?? '') + body)
      .digest('hex');
  }

  it('first entry uses empty prev', () => {
    const h = chainHash(null, '{"a":1}');
    expect(h).toHaveLength(64);
  });

  it('hashes are deterministic and chain', () => {
    const h1 = chainHash(null, 'evt1');
    const h2 = chainHash(h1, 'evt2');
    const h3 = chainHash(h2, 'evt3');

    expect(chainHash(null, 'evt1')).toBe(h1);
    expect(chainHash(h1, 'evt2')).toBe(h2);
    expect(chainHash(h2, 'evt3')).toBe(h3);
  });

  it('tampering the middle row breaks the chain', () => {
    const h1 = chainHash(null, 'evt1');
    const h2 = chainHash(h1, 'evt2');
    const h3 = chainHash(h2, 'evt3');

    const tampered = chainHash(h1, 'evt2-tampered');
    const reChained = chainHash(tampered, 'evt3');

    expect(tampered).not.toBe(h2);
    expect(reChained).not.toBe(h3);
  });

  it('SecurityService.append and verifyChain survive JSONB key reordering and detect tampering', async () => {
    const storedRows: any[] = [];
    const executeRawMock = jest.fn().mockResolvedValue(1);
    const prismaMock: any = {
      $transaction: async (fn: any) =>
        fn({
          $executeRaw: executeRawMock,
          securityLog: prismaMock.securityLog,
        }),
      securityLog: {
        findFirst: jest.fn(async ({ where }: any) => {
          const rows = storedRows.filter((r) => r.orgId === where.orgId);
          return rows.length ? rows[rows.length - 1] : null;
        }),
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `row-${storedRows.length + 1}`, ...data };
          storedRows.push(row);
          return row;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          storedRows
            .filter((r) => r.orgId === where.orgId)
            .map((r) => ({ ...r })),
        ),
      },
    };

    const svc = new SecurityService(prismaMock);
    await svc.append({
      orgId: 'org-1',
      eventType: 'CONFIG_CHANGED' as any,
      userId: 'user-1',
      payload: { zeta: 1, alpha: { b: 2, a: 3 } },
    });
    await svc.append({
      orgId: 'org-1',
      eventType: 'CONFIG_CHANGED' as any,
      userId: 'user-2',
      payload: { second: true, first: 'ok' },
    });

    expect(executeRawMock).toHaveBeenCalledTimes(2);

    // Simulate Postgres jsonb returning keys in different insertion order
    storedRows[0].payload = { alpha: { a: 3, b: 2 }, zeta: 1 };
    const valid = await svc.verifyChain('org-1');
    expect(valid).toEqual({ ok: true, brokenAtIndex: -1, total: 2 });

    // Tamper payload after write
    storedRows[0].payload = { alpha: { a: 999, b: 2 }, zeta: 1 };
    const broken = await svc.verifyChain('org-1');
    expect(broken).toEqual({ ok: false, brokenAtIndex: 0, total: 2 });
  });
});

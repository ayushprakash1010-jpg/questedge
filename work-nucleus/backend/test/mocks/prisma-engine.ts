import { PrismaService } from '../../src/prisma/prisma.service';

type Row = Record<string, any>;

/** Encodes dates the way the engine sends them. */
const encode = (value: any) =>
  value instanceof Date ? { $type: 'DateTime', value: value.toISOString() } : value;

/** Returns the parts of a row that a generated query selects. */
function pick(row: any, selection: Record<string, any>): any {
  if (Array.isArray(row)) return row.map((item) => pick(item, selection));
  if (row === null || row === undefined) return null;
  const out: Row = {};
  if (selection.$scalars) {
    for (const [key, value] of Object.entries(row)) out[key] = encode(value);
  }
  for (const [key, wanted] of Object.entries(selection)) {
    if (key.startsWith('$')) continue;
    if (wanted === false) delete out[key];
    else if (wanted === true) out[key] = encode(row[key] ?? null);
    else if (key.startsWith('_')) {
      // _count comes back as numbers, _sum as decimals
      const one = key === '_count' ? 1 : { $type: 'Decimal', value: '1' };
      out[key] = Object.fromEntries(Object.keys(wanted.selection).map((k) => [k, one]));
    } else out[key] = pick(row[key], wanted.selection);
  }
  return out;
}

/**
 * The real PrismaService with only its query engine replaced. The engine returns whatever the
 * generated query selects from one row per model, like the database would, so a service that
 * selects a secret column gets it back. It ignores `where`.
 *
 * Relations on a row must be non-enumerable, so a query only gets them when it asks.
 */
export function createEnginePrisma(rows: Record<string, Row>): PrismaService {
  const prisma = new PrismaService();
  const engine = (prisma as any)._engine;

  const answer = ({ modelName, action, query }: any) => {
    const row = rows[modelName];
    let result: any;
    if (action === 'groupBy') result = [];
    else if (action === 'aggregate') result = pick({}, query.selection);
    else if (action === 'findMany') result = row ? [pick(row, query.selection)] : [];
    else if (action.endsWith('Many')) result = { count: 1 };
    else result = row ? pick(row, query.selection) : null;
    return { data: { [action]: result } };
  };
  engine.start = async () => undefined;
  engine.request = async (query: any) => answer(query);
  engine.requestBatch = async (queries: any[]) => queries.map(answer);
  engine.transaction = async () => ({ id: 'tx-1', payload: {} });
  return prisma;
}

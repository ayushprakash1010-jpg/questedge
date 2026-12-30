/**
 * A tiny in-memory stand-in for Prisma reads. It applies `select`/`include` and the parts of
 * `where` the services use, so a test fails when a query forgets a field or matches too much.
 */
type Row = Record<string, any>;

/** JSON columns these tests use. Prisma returns them whole, like any other column. */
const JSON_COLUMNS = [
  'approvalChain',
  'negotiationLog',
  'breakup',
  'brandingJson',
  'items',
  'submissions',
  'signals',
];

const isRelation = (key: string, value: unknown) =>
  !JSON_COLUMNS.includes(key) &&
  value !== null &&
  typeof value === 'object' &&
  !(value instanceof Date) &&
  !(Array.isArray(value) && value.every((item) => typeof item !== 'object'));

export function project(row: any, args: { select?: Row; include?: Row } = {}): any {
  if (row === null || row === undefined) return row;
  if (Array.isArray(row)) return row.map((item) => project(item, args));

  const picked: Row = args.select
    ? {}
    : Object.fromEntries(Object.entries(row).filter(([key, value]) => !isRelation(key, value)));
  for (const [key, spec] of Object.entries(args.select ?? args.include ?? {})) {
    if (spec && key in row) {
      picked[key] = isRelation(key, row[key])
        ? project(row[key], spec === true ? {} : (spec as Row))
        : row[key];
    }
  }
  return picked;
}

export function matchesWhere(row: any, where: Row = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (condition === undefined) return true;
    if (key === 'AND') return [condition].flat().every((part) => matchesWhere(row, part));
    if (key === 'OR') return condition.some((part: Row) => matchesWhere(row, part));

    const value = row?.[key] ?? null;
    if (condition === null || typeof condition !== 'object') return value === condition;
    if ('is' in condition) {
      return condition.is === null
        ? value === null
        : value !== null && matchesWhere(value, condition.is);
    }
    if ('some' in condition || 'none' in condition) {
      const matches = [value ?? []]
        .flat()
        .some((item) => matchesWhere(item, condition.some ?? condition.none));
      return 'some' in condition ? matches : !matches;
    }
    if ('contains' in condition) {
      return String(value ?? '').toLowerCase().includes(condition.contains.toLowerCase());
    }
    if ('equals' in condition) {
      return String(value ?? '').toLowerCase() === String(condition.equals).toLowerCase();
    }
    if ('in' in condition) return condition.in.includes(value);
    if ('notIn' in condition) return !condition.notIn.includes(value);
    if ('not' in condition) return value !== condition.not;
    if ('gte' in condition) return value !== null && value >= condition.gte;
    if ('gt' in condition) return value !== null && value > condition.gt;
    if ('lt' in condition) return value !== null && value < condition.lt;
    return value !== null && matchesWhere(value, condition);
  });
}

/** A client where every model not in `tables` exists and is empty. */
export function prismaClient(tables: Record<string, any>): any {
  const client: any = new Proxy(tables, {
    get: (known, model: string) => (known[model] ??= prismaTable([])),
  });
  tables.$transaction ??= jest.fn((work: any) =>
    typeof work === 'function' ? work(client) : Promise.all(work),
  );
  return client;
}

/** One model, backed by full rows. Writes return the new row but do not change `rows`. */
export function prismaTable(rows: Row[]) {
  const find = (args: Row = {}) =>
    rows.filter((row) => matchesWhere(row, args.where)).map((row) => project(row, args));
  const findOne = jest.fn(async (args?: Row) => find(args)[0] ?? null);
  return {
    findMany: jest.fn(async (args?: Row) => find(args)),
    findFirst: findOne,
    findUnique: findOne,
    count: jest.fn(async (args?: Row) => find(args).length),
    groupBy: jest.fn(async () => []),
    aggregate: jest.fn(async () => ({ _sum: {} })),
    create: jest.fn(async ({ data, select }: Row) => (select ? project(data, { select }) : data)),
    update: jest.fn(async ({ where, data, select, include }: Row) =>
      project(
        { ...rows.find((row) => matchesWhere(row, where)), ...data },
        { select, include },
      ),
    ),
    updateMany: jest.fn(async () => ({ count: 0 })),
  };
}

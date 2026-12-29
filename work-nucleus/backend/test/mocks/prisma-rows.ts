/**
 * A tiny in-memory stand-in for Prisma reads. It applies `select`/`include` and the parts of
 * `where` the services use, so a test fails when a query forgets a field or matches too much.
 */
type Row = Record<string, any>;

const isRelation = (value: unknown) =>
  value !== null &&
  typeof value === 'object' &&
  !(value instanceof Date) &&
  !(Array.isArray(value) && value.every((item) => typeof item !== 'object'));

export function project(row: any, args: { select?: Row; include?: Row } = {}): any {
  if (row === null || row === undefined) return row;
  if (Array.isArray(row)) return row.map((item) => project(item, args));

  const picked: Row = args.select
    ? {}
    : Object.fromEntries(Object.entries(row).filter(([, value]) => !isRelation(value)));
  for (const [key, spec] of Object.entries(args.select ?? args.include ?? {})) {
    if (spec && key in row) {
      picked[key] = isRelation(row[key])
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
    if ('contains' in condition) {
      return String(value ?? '').toLowerCase().includes(condition.contains.toLowerCase());
    }
    if ('equals' in condition) {
      return String(value ?? '').toLowerCase() === String(condition.equals).toLowerCase();
    }
    if ('in' in condition) return condition.in.includes(value);
    if ('not' in condition) return value !== condition.not;
    if ('gte' in condition) return value !== null && value >= condition.gte;
    if ('gt' in condition) return value !== null && value > condition.gt;
    return value !== null && matchesWhere(value, condition);
  });
}

/** Read methods for one model, backed by full rows. */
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
    create: jest.fn(async ({ data }: Row) => data),
    update: jest.fn(async ({ data }: Row) => data),
    updateMany: jest.fn(async () => ({ count: 0 })),
  };
}

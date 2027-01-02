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
  'content',
  'items',
  'submissions',
  'signals',
  'matrix',
  'bonusMatrix',
  'splits',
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

const lower = (value: unknown) => String(value ?? '').toLowerCase();

/** Like Postgres ILIKE, which Prisma uses for a case-insensitive `equals`: `_` and `%` are wildcards. */
function matchesILike(value: unknown, pattern: string): boolean {
  const regex = pattern.replace(/\\?[^]/g, (part) => {
    if (part === '_') return '[^]';
    if (part === '%') return '[^]*';
    return part.slice(-1).replace(/[\\^$.*+?()[\]{}|/-]/, '\\$&');
  });
  return new RegExp(`^${regex}$`, 'i').test(String(value));
}

export function matchesWhere(row: any, where: Row = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (condition === undefined) return true;
    if (key === 'AND') return [condition].flat().every((part) => matchesWhere(row, part));
    if (key === 'OR') return condition.some((part: Row) => matchesWhere(row, part));
    if (key === 'NOT') return ![condition].flat().some((part) => matchesWhere(row, part));

    const value = row?.[key] ?? null;
    // A compound unique key, such as `candidateProfileId_mandateId: { ... }`
    if (/^\w+_\w+$/.test(key) && value === null && condition && typeof condition === 'object') {
      return matchesWhere(row, condition);
    }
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
    if ('startsWith' in condition) return String(value ?? '').startsWith(condition.startsWith);
    if ('array_contains' in condition) {
      return condition.array_contains.every((item: unknown) => [value ?? []].flat().includes(item));
    }
    if ('equals' in condition) {
      return condition.mode === 'insensitive'
        ? value !== null && matchesILike(value, condition.equals)
        : value === condition.equals;
    }
    if ('in' in condition) {
      return condition.mode === 'insensitive'
        ? value !== null && condition.in.some((item: unknown) => lower(item) === lower(value))
        : condition.in.includes(value);
    }
    if ('notIn' in condition) return !condition.notIn.includes(value);
    if ('not' in condition) {
      // `not: { startsWith: ... }`. In SQL an empty column matches neither side of a NOT.
      return condition.not !== null && typeof condition.not === 'object'
        ? value !== null && !matchesWhere(row, { [key]: condition.not })
        : value !== condition.not;
    }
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
    findUniqueOrThrow: jest.fn(async (args?: Row) => {
      const [row] = find(args);
      if (!row) throw new Error('Record not found');
      return row;
    }),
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
    upsert: jest.fn(async ({ where, create, update, select }: Row) => {
      const row = rows.find((item) => matchesWhere(item, where));
      return project(row ? { ...row, ...update } : create, { select });
    }),
    updateMany: jest.fn(async (args?: Row) => ({ count: find({ where: args?.where }).length })),
    updateManyAndReturn: jest.fn(async ({ where, data, select }: Row) =>
      rows
        .filter((row) => matchesWhere(row, where))
        .map((row) => project({ ...row, ...data }, { select })),
    ),
    createMany: jest.fn(async ({ data }: Row) => ({ count: [data].flat().length })),
    deleteMany: jest.fn(async (args?: Row) => ({ count: find({ where: args?.where }).length })),
  };
}

/** Like `prismaTable`, but writes change `rows`, so a test can check what was saved. */
export function savingTable(rows: Row[]) {
  const matching = (where?: Row) => rows.filter((row) => matchesWhere(row, where));
  const save = (row: Row, data: Row) => {
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      const step = value?.increment ?? (value?.decrement && -value.decrement);
      row[key] = step ? row[key] + step : value;
    }
    return row;
  };
  const create = async ({ data, select }: Row) => {
    const row = save({ id: `new-${rows.length + 1}` }, data);
    rows.push(row);
    return project(row, { select });
  };
  const update = async ({ where, data, select, include }: Row) => {
    const [row] = matching(where);
    if (!row) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
    return project(save(row, data), { select, include });
  };
  const updateManyAndReturn = async ({ where, data, select }: Row) =>
    matching(where).map((row) => project(save(row, data), { select }));
  return {
    ...prismaTable(rows),
    create: jest.fn(create),
    update: jest.fn(update),
    updateManyAndReturn: jest.fn(updateManyAndReturn),
    updateMany: jest.fn(async (args: Row) => ({ count: (await updateManyAndReturn(args)).length })),
    upsert: jest.fn(async ({ where, create: data, update: changes }: Row) =>
      matching(where).length ? update({ where, data: changes }) : create({ data }),
    ),
    deleteMany: jest.fn(async (args: Row = {}) => {
      const gone = matching(args.where);
      rows.splice(0, rows.length, ...rows.filter((row) => !gone.includes(row)));
      return { count: gone.length };
    }),
  };
}

/**
 * A client over `data`, one list of rows per model, where writes are saved. Transactions run one
 * after another and undo their writes if they fail, as row locks and rollback would.
 */
export function savingClient(data: Record<string, Row[]>): any {
  const tables: Record<string, any> = {};
  let queue: Promise<unknown> = Promise.resolve();
  const run = async (work: any) => {
    const before = Object.values(data).map((rows) => ({
      rows,
      saved: rows.map((row) => ({ row, copy: { ...row } })),
    }));
    try {
      return await (typeof work === 'function' ? work(client) : Promise.all(work));
    } catch (err) {
      for (const { rows, saved } of before) {
        for (const { row, copy } of saved) {
          for (const key of Object.keys(row)) delete row[key];
          Object.assign(row, copy);
        }
        rows.splice(0, rows.length, ...saved.map(({ row }) => row));
      }
      throw err;
    }
  };
  tables.$transaction = jest.fn((work: any) => {
    const result = queue.then(() => run(work));
    queue = result.catch(() => undefined);
    return result;
  });
  const client: any = new Proxy(tables, {
    get: (known, model) => {
      if (typeof model !== 'string' || model === 'then') return undefined;
      return (known[model] ??= savingTable((data[model] ??= [])));
    },
  });
  return client;
}

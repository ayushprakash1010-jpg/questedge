import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

/** The statements in a SQL file, without comments. */
function statements(...path: string[]): string[] {
  return readFileSync(join(process.cwd(), 'prisma', ...path), 'utf8')
    .replace(/--.*$/gm, '')
    .split(';')
    .map((statement) => statement.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

it('seed.sql only adds missing rows', () => {
  const seed = statements('seed.sql');

  expect(seed).toHaveLength(1);
  expect(seed[0]).toMatch(/^INSERT INTO "skills" /);
  expect(seed[0]).toMatch(/ON CONFLICT DO NOTHING$/);
  expect(seed.join()).not.toMatch(/\b(DELETE|TRUNCATE|DROP|UPDATE|ALTER)\b/i);
});

it('no migration starts with a byte-order mark, which the database cannot read', () => {
  const folder = join(process.cwd(), 'prisma', 'migrations');
  const migrations = readdirSync(folder).filter((name) => !name.endsWith('.toml'));
  const marked = migrations.filter((name) =>
    readFileSync(join(folder, name, 'migration.sql'), 'utf8').startsWith('\uFEFF'),
  );

  expect(migrations).toContain('0001_baseline');
  expect(marked).toEqual([]);
});

it('migration 0013 only adds columns that existing rows and the old code can ignore', () => {
  const folder = readdirSync(join(process.cwd(), 'prisma', 'migrations')).find((name) =>
    name.startsWith('0013_'),
  )!;
  const changes = statements('migrations', folder, 'migration.sql');

  expect(changes.length).toBeGreaterThan(10);
  for (const change of changes) {
    expect(change).toMatch(
      /^(ALTER TABLE "\w+" ADD COLUMN IF NOT EXISTS "\w+" |CREATE UNIQUE INDEX IF NOT EXISTS )/,
    );
    if (change.includes('NOT NULL')) expect(change).toMatch(/NOT NULL DEFAULT \S+$/);
  }
  // The one unique index is on a column added here, so no existing row can break it
  expect(changes.filter((change) => change.startsWith('CREATE'))).toEqual([
    expect.stringContaining('("guest_confirm_token_hash")'),
  ]);
});

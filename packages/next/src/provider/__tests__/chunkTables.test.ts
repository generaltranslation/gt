import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';

const readFileSync = vi.hoisted(() => vi.fn<(path: string) => Buffer>());
vi.mock('node:fs', () => ({ readFileSync }));

const files = new Map<string, Buffer>();
const index = join('server', 'gt-chunks.json');

beforeEach(() => {
  vi.resetModules();
  files.clear();
  readFileSync.mockReset().mockImplementation((file) => {
    const contents = files.get(file);
    if (!contents) throw new Error('Missing file');
    return contents;
  });
});

function deploy(text: string, dir = 'server') {
  const tables = { tables: { HOISTED: { label: text } }, imports: {} };
  const data = Buffer.from(JSON.stringify(tables));
  const digest = createHash('sha256').update(data).digest('base64url');
  const file = join(dir, 'gt-chunks', digest + '.json');
  files.set(
    join(dir, 'gt-chunks.json'),
    Buffer.from(JSON.stringify({ fr: digest }))
  );
  files.set(file, data);
  return { file, tables };
}

it('returns the table synchronously and reuses it until the digest or build directory changes', async () => {
  const { readChunkTables } = await import('../chunkTables');
  const first = deploy('Bonjour');
  expect(readChunkTables(index, 'fr')).toEqual(first.tables);
  files.delete(first.file);
  expect(readChunkTables(index, 'fr')).toEqual(first.tables);
  const next = deploy('Salut');
  expect(readChunkTables(index, 'fr')).toEqual(next.tables);
  const other = deploy('Salut', 'other');
  expect(readChunkTables(join('other', 'gt-chunks.json'), 'fr')).toEqual(
    next.tables
  );
  expect(readFileSync).toHaveBeenCalledWith(other.file);
});

it('never reads a path from an inherited locale or an invalid digest', async () => {
  const { readChunkTables } = await import('../chunkTables');
  files.set(index, Buffer.from('{"fr":"../other"}'));
  for (const locale of ['toString', 'fr', 'de']) {
    expect(readChunkTables(index, locale)).toBeUndefined();
  }
  expect(readFileSync.mock.calls).toEqual([[index], [index], [index]]);
});

it('retries missing or corrupt output and does not expose invalid JSON', async () => {
  const { readChunkTables } = await import('../chunkTables');
  const { file, tables } = deploy('Salut');
  files.delete(file);
  expect(() => readChunkTables(index, 'fr')).toThrow(
    /Could not read translation chunks/
  );
  files.set(file, Buffer.from('{}'));
  expect(() => readChunkTables(index, 'fr')).toThrow(
    /Could not read translation chunks/
  );
  files.set(index, Buffer.from('private content'));
  expect(() => readChunkTables(index, 'fr')).not.toThrow(/private content/);
  deploy('Salut');
  expect(readChunkTables(index, 'fr')).toEqual(tables);
});

it('keeps only the four most recently used tables', async () => {
  const { readChunkTables } = await import('../chunkTables');
  for (const label of [
    'first',
    'second',
    'third',
    'fourth',
    'first',
    'fifth',
  ]) {
    deploy(label);
    readChunkTables(index, 'fr');
  }
  const first = deploy('first');
  files.delete(first.file);
  expect(readChunkTables(index, 'fr')).toEqual(first.tables);
  const second = deploy('second');
  files.delete(second.file);
  expect(() => readChunkTables(index, 'fr')).toThrow(
    /Could not read translation chunks/
  );
});

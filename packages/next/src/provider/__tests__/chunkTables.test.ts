import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';

const readFile = vi.hoisted(() => vi.fn<(path: string) => Promise<Buffer>>());
vi.mock('node:fs/promises', () => ({ readFile }));

const files = new Map<string, Buffer>();
const index = join('server', 'gt-chunks.json');

beforeEach(() => {
  vi.resetModules();
  files.clear();
  readFile.mockReset().mockImplementation(async (file) => {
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
  return { file, digest, tables };
}

it('reuses a table until the locale digest or build directory changes', async () => {
  const { readChunkTables } = await import('../chunkTables');
  const first = deploy('Bonjour');
  await expect(readChunkTables(index, 'fr')).resolves.toEqual(first.tables);
  files.delete(first.file);
  await expect(readChunkTables(index, 'fr')).resolves.toEqual(first.tables);
  const next = deploy('Salut');
  await expect(readChunkTables(index, 'fr')).resolves.toEqual(next.tables);
  const other = deploy('Salut', 'other');
  await expect(
    readChunkTables(join('other', 'gt-chunks.json'), 'fr')
  ).resolves.toEqual(next.tables);
  expect(readFile).toHaveBeenCalledWith(other.file);
});

it('never reads a path from an inherited locale or an invalid digest', async () => {
  const { readChunkTables } = await import('../chunkTables');
  files.set(index, Buffer.from('{"fr":"../other"}'));
  for (const locale of ['toString', 'fr', 'de']) {
    await expect(readChunkTables(index, locale)).resolves.toBeUndefined();
  }
  expect(readFile.mock.calls).toEqual([[index], [index], [index]]);
});

it('retries missing or corrupt output and does not expose invalid JSON', async () => {
  const { readChunkTables } = await import('../chunkTables');
  const { file, tables } = deploy('Salut');
  files.delete(file);
  await expect(readChunkTables(index, 'fr')).rejects.toThrow(
    /Could not read translation chunks/
  );
  files.set(file, Buffer.from('{}'));
  await expect(readChunkTables(index, 'fr')).rejects.toThrow(
    /Could not read translation chunks/
  );
  files.set(index, Buffer.from('private content'));
  await expect(readChunkTables(index, 'fr')).rejects.not.toThrow(
    /private content/
  );
  deploy('Salut');
  await expect(readChunkTables(index, 'fr')).resolves.toEqual(tables);
});

it('shares pending reads even when more locales are loading than fit in the cache', async () => {
  const { readChunkTables } = await import('../chunkTables');
  const locales = ['fr', 'ja', 'ko', 'es', 'de'];
  const entries = locales.map((locale) => deploy(locale));
  const digests = Object.fromEntries(
    entries.map(({ digest }, i) => [locales[i], digest])
  );
  files.set(index, Buffer.from(JSON.stringify(digests)));
  const load = () =>
    Promise.all(locales.map((locale) => readChunkTables(index, locale)));
  const tables = entries.map((entry) => entry.tables);
  await expect(Promise.all([load(), load(), load()])).resolves.toEqual([
    tables,
    tables,
    tables,
  ]);
  const reads = readFile.mock.calls.filter(([file]) => file !== index);
  expect(reads).toEqual(entries.map(({ file }) => [file]));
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
    await readChunkTables(index, 'fr');
  }
  const first = deploy('first');
  files.delete(first.file);
  await expect(readChunkTables(index, 'fr')).resolves.toEqual(first.tables);
  const second = deploy('second');
  files.delete(second.file);
  await expect(readChunkTables(index, 'fr')).rejects.toThrow(
    /Could not read translation chunks/
  );
});

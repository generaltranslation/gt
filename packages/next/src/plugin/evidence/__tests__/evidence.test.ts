import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { parse } from '@babel/parser';
import { expect, it, onTestFinished, vi } from 'vitest';
import {
  withTranslationEvidence,
  type TranslationEvidenceReport,
} from '../../../experimental/evidence';
import { injectEvidence } from '../inject';

const one = '0000000000000001',
  two = '0000000000000002';
const path = 'src/app/view.tsx';
const pattern = '*.{js,jsx,ts,tsx,mjs,mts,cjs,cts}';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

function fixture(source = 'const title = t`Title`') {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'gt-evidence-')));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const manifestPath = join(root, 'manifest.json'),
    distDir = join(root, '.next');
  for (const dir of ['src/app', '.next/server', '.next/static/chunks'])
    mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, path), source);
  function site(expression: string, hashes = [one]) {
    const start = source.indexOf(expression),
      end = start + expression.length;
    return {
      id: sha(JSON.stringify([path, start, end])).slice(0, 16),
      start,
      end,
      hashes,
      kind: 'direct',
      resolution: hashes.length === 1 ? 'exact' : 'finite',
    };
  }
  const file = {
    path,
    digest: sha(source),
    sites: [site('t`Title`')] as object[],
    diagnostics: [] as object[],
  };
  const manifest = {
    format: 'gt-extract-manifest',
    version: 1,
    incomplete: false,
    files: [file],
  };

  const onReport = vi.fn<(report: TranslationEvidenceReport) => void>();
  const previous = vi.fn(async () => {});
  function configure(sites: object[] = file.sites) {
    file.sites = sites;
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const config = withTranslationEvidence(
      {
        turbopack: {
          rules: {
            '*.tsx': { loaders: ['other'] },
            [pattern]: { loaders: ['existing'] },
          },
        },
        compiler: { runAfterProductionCompile: previous },
      },
      { root, manifestPath, sourceDirs: ['src/app'], onReport }
    );
    const rules = config.turbopack!.rules!;
    const [rule] = Object.values(rules)[0] as {
      loaders: {
        options: ReturnType<
          ThisParameterType<typeof injectEvidence>['getOptions']
        >;
      }[];
    }[];
    const dependency = vi.fn();
    function load(input = source, resource = path) {
      return injectEvidence.call(
        {
          resourcePath: join(root, resource),
          getOptions: () => rule!.loaders[0]!.options,
          addDependency: dependency,
        },
        input
      );
    }
    const finish = () =>
      config.compiler!.runAfterProductionCompile!({
        projectDir: root,
        distDir,
      });
    return { load, finish, dependency, rules };
  }
  return {
    root,
    manifestPath,
    distDir,
    site,
    file,
    manifest,
    configure,
    onReport,
    previous,
  };
}

it('prepends production evidence, preserves nested JSX and reports each physical copy once', async () => {
  const view = '<T>{t`Title`}</T>';
  const source = 'const card = <>🌍' + view + '</>';
  const { root, site, configure, distDir, previous, onReport, manifestPath } =
    fixture(source);
  const { load, dependency, finish, rules } = configure([
    { ...site(view), jsxChild: true },
    site('t`Title`', [one, two]),
  ]);
  expect(Object.keys(rules).slice(1)).toEqual(['*.tsx', pattern]);
  expect(Object.values(rules)[0]).toMatchObject([
    { condition: { all: ['production', { not: 'foreign' }] } },
  ]);
  expect(rules[pattern]).toEqual({ loaders: ['existing'] });
  const output = load();
  expect(load()).toBe(output);
  expect(dependency).toHaveBeenCalledWith(manifestPath);
  expect(output.replaceAll(/globalThis\.GTE1_[0-9a-f]{16}/g, 'read')).toBe(
    'const card = <>🌍{(read,<T>{(read,t`Title`)}</T>)}</>'
  );
  parse(output, { plugins: ['jsx'] });
  const files = ['static/chunks/a.js', 'static/chunks/b.js'];
  for (const file of files) writeFileSync(join(distDir, file), output + output);
  await finish();
  expect(previous).toHaveBeenCalledBefore(onReport);
  expect(onReport).toHaveBeenCalledExactlyOnceWith(
    {
      client: new Map(
        files.map((file) => [
          file,
          [
            { kind: 'direct', hash: one },
            { kind: 'direct', hash: two },
          ],
        ])
      ),
      server: new Map(),
      fallback: [],
    },
    { projectDir: root, distDir, sourceFiles: [path] }
  );
  expect(readFileSync(join(distDir, files[0]!), 'utf8')).toBe(output + output);
});

it('preserves UTF-16 offsets when the loader strips a BOM and still rejects edits', async () => {
  const source = 'const icon = "🌎"; const title = t`Title`';
  const { root, configure } = fixture('\uFEFF' + source);
  const { load, finish } = configure();
  expect(load(source)).toBe(load().slice(1));
  expect(load(source)).toMatch(/\(globalThis\.GTE1_[0-9a-f]{16},t`Title`\)$/);
  expect(() => load(source + ' ')).toThrow(/Stale/);
  writeFileSync(join(root, path), source);
  await expect(finish()).rejects.toThrow(/Stale/);
});

it('scans the files inside route directories ending in .js', async () => {
  const { root, configure, distDir, onReport } = fixture();
  const { load, finish } = configure();
  const route = 'server/app/sw.js';
  mkdirSync(join(distDir, route), { recursive: true });
  writeFileSync(join(distDir, route, 'route.js'), load());
  await finish();
  expect(onReport).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      server: new Map([
        ['server/app/sw.js/route.js', [{ kind: 'direct', hash: one }]],
      ]),
    }),
    { projectDir: root, distDir, sourceFiles: [path] }
  );
});

it('keeps configured tag evaluation, receiver and semicolonless statement boundaries', () => {
  const expression = 'obj.tag(1)`Title`';
  const { site, configure } = fixture('before()\n' + expression);
  const { load } = configure([site(expression)]);
  const obj = {
    tag(value: number) {
      expect(this).toBe(obj);
      return ([text]: TemplateStringsArray) => text + String(value);
    },
  };
  expect(runInNewContext(load(), { before: () => 0, obj })).toBe('Title1');
});

it('protects deferred and missing sites independently of shared hashes and SSR copies', async () => {
  const { configure, site, distDir, onReport } = fixture(
    "import { getGT as read } from 'gt-next/server'; async function page(){const t=await read();return t`Page`} function helper(t){return t`Title`} const x = msg`Later`"
  );
  const { load, finish } = configure([
    site('t`Page`', [two]),
    site('t`Title`'),
    { ...site('msg`Later`'), kind: 'deferred' },
  ]);
  const output = load();
  writeFileSync(join(distDir, 'server/a.js'), output);
  await finish();
  expect(onReport.mock.calls[0]![0].fallback).toEqual([
    { hash: one, kind: 'unknown' },
    { hash: one, kind: 'deferred' },
  ]);
  writeFileSync(join(distDir, 'server/a.js'), '');
  writeFileSync(
    join(distDir, 'static/chunks/a.js'),
    output.split('function helper')[1]!
  );
  await finish();
  expect(onReport.mock.calls[1]![0].fallback).toEqual([
    { hash: two, kind: 'unknown' },
    { hash: one, kind: 'deferred' },
  ]);
});

it.each([
  { kind: 'unknown' },
  { resolution: 'unknown' },
  { hashes: [] },
  { hashes: ['invalid'] },
  { hashes: [one, two] },
  { resolution: 'finite' },
  { resolution: 'finite', hashes: [one, one] },
  { resolution: 'finite', hashes: [two, one] },
  { id: two },
  { start: -1 },
  { end: 1000 },
  { jsxChild: true },
])('rejects malformed or inconsistent site %j', (change) => {
  const { configure, site } = fixture();
  expect(() => configure([{ ...site('t`Title`'), ...change }])).toThrow(
    /manifest|translation site|JSX translation context/i
  );
});

it.each([
  ['enum globalThis { value };t`Title`', 't`Title`', /unshadowed/],
  [
    'namespace globalThis { export const value = 0 };t`Title`',
    't`Title`',
    /unshadowed/,
  ],
  ['const globalThis={};t`Title`', 't`Title`', /unshadowed/],
  ['function f(globalThis){return t`Title`}', 't`Title`', /unshadowed/],
  ['const text = "GTE1_";t`Title`', 't`Title`', /Reserved/],
  ['const x=t`Title`', 'Title', /offsets/],
  [
    'const x=<div><T>Title</T></div>',
    '<T>Title</T>',
    /JSX translation context/,
  ],
] as const)('rejects unsafe edits to %s', (source, expression, error) => {
  const { configure, site } = fixture(source);
  expect(() => configure([site(expression)])).toThrow(error);
});

it('rejects incomplete, duplicate or out-of-scope inputs', () => {
  const { file, configure, manifest, site } = fixture();
  manifest.version = 2;
  expect(() => configure()).toThrow(/complete v1/);
  manifest.version = 1;
  manifest.incomplete = true;
  expect(() => configure()).toThrow(/complete v1/);
  manifest.incomplete = false;
  const duplicate = site('t`Title`');
  expect(() => configure([duplicate, duplicate])).toThrow(
    /duplicate translation site/
  );
  file.sites = [duplicate];
  manifest.files.push(file);
  expect(() => configure()).toThrow(/Duplicate/);
  manifest.files.pop();
  file.diagnostics = [{ code: 'unresolved-reader' }];
  expect(() => configure()).toThrow(/complete v1/);
  file.diagnostics = [];
  file.path = '../outside.tsx';
  expect(() => configure()).toThrow(/project-relative/);
});

it('rejects source drift at each build boundary and new in-scope files', async () => {
  const { root, configure, onReport } = fixture();
  const { load, finish } = configure();
  expect(load('other', 'outside.ts')).toBe('other');
  expect(() => load('edited')).toThrow(/Stale/);
  expect(() => load('new', 'src/app/new.ts')).toThrow(/Missing/);
  writeFileSync(join(root, path), 'edited');
  await expect(finish()).rejects.toThrow(/Stale/);
  expect(() => configure()).toThrow(/Stale/);
  writeFileSync(join(root, 'src/app/new.ts'), 'new');
  expect(() => configure()).toThrow(/Missing/);
  expect(onReport).not.toHaveBeenCalled();
});

it('invalidates a warm worker and rejects tokens from a different snapshot', async () => {
  const { configure, manifestPath, distDir, onReport, site } = fixture();
  const { load, finish } = configure();
  const output = load();
  writeFileSync(manifestPath, readFileSync(manifestPath, 'utf8') + ' ');
  expect(() => load()).toThrow(/changed/);
  await expect(finish()).rejects.toThrow(/changed/);
  const next = configure([site('t`Title`', [two])]);
  expect(next.load()).not.toBe(output);
  writeFileSync(join(distDir, 'static/chunks/previous.js'), output);
  await expect(next.finish()).rejects.toThrow(/foreign/);
  expect(onReport).not.toHaveBeenCalled();
});

it('keeps a lost copy at a different site unknown even when the hash survives in the browser', async () => {
  const { configure, site, distDir, onReport } = fixture(
    'function a(t){return t`Title`} function b(t){return t`Other`}'
  );
  const { load, finish } = configure([site('t`Title`'), site('t`Other`')]);
  const [client, server] = load().split('function b');
  writeFileSync(join(distDir, 'static/chunks/a.js'), client!);
  writeFileSync(join(distDir, 'server/b.js'), server!);
  await finish();
  expect(onReport.mock.calls[0]![0].fallback).toEqual([
    { kind: 'unknown', hash: one },
  ]);
});

it('rejects a known token that no longer appears as a global property read', async () => {
  const { configure, distDir, onReport } = fixture();
  const { load, finish } = configure();
  writeFileSync(
    join(distDir, 'server/rewrite.js'),
    load().replace('globalThis.', '')
  );
  await expect(finish()).rejects.toThrow(/foreign/);
  expect(onReport).not.toHaveBeenCalled();
});

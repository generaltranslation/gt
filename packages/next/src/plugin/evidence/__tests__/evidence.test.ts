import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { parse } from '@babel/parser';
import { assert, expect, it, onTestFinished, vi } from 'vitest';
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

function fixture(source = 'const title = t`Title`', project = '.') {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'gt-evidence-')));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
  onTestFinished(() => {
    cwd.mockRestore();
  });
  const app = join(root, project);
  mkdirSync(join(app, '.gt'), { recursive: true });
  const manifestPath = join(app, '.gt', 'manifest.json'),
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
    scope: {
      project,
      include: ['src/app/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}'],
      exclude: ['**/node_modules/**', '**/.next/**', '**/*.d.{ts,mts,cts}'],
    },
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
      {
        manifestPath: project === '.' ? '.gt/manifest.json' : manifestPath,
        onReport,
      }
    );
    const rules = config.turbopack?.rules;
    assert.isDefined(rules);
    const first = Object.values(rules)[0];
    assert.isArray(first);
    const [rule] = first as {
      loaders: {
        options: ReturnType<
          ThisParameterType<typeof injectEvidence>['getOptions']
        >;
      }[];
    }[];
    assert.isDefined(rule);
    const [loader] = rule.loaders;
    assert.isDefined(loader);
    const dependency = vi.fn();
    function load(input = source, resource = path) {
      return injectEvidence.call(
        {
          resourcePath: join(root, resource),
          getOptions: () => loader.options,
          addDependency: dependency,
        },
        input
      );
    }
    const compile = config.compiler?.runAfterProductionCompile;
    assert.isDefined(compile);
    const finish = (projectDir = app) =>
      compile({
        projectDir,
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

it('points invalid report handlers to the Next.js configuration', () => {
  const options = { manifestPath: 'missing.json', onReport: false };
  // @ts-expect-error JavaScript configs can supply a non-function handler.
  expect(() => withTranslationEvidence({}, options)).toThrow(
    /Invalid withTranslationEvidence option.*onReport.*function.*next\.config/s
  );
});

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
  const [firstFile] = files;
  assert.isDefined(firstFile);
  expect(readFileSync(join(distDir, firstFile), 'utf8')).toBe(output + output);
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

it.each(["later('Read later')", 'later(`Read later`)'])(
  'tracks deferred literal calls through an aliased msg import (%s)',
  async (expression) => {
    const source =
      "import { msg as later } from 'gt-next'; before()\n" + expression;
    const { configure, site, onReport, distDir } = fixture(source);
    const { load, finish } = configure([
      { ...site(expression), kind: 'deferred' },
    ]);
    const output = load();
    expect(output).toContain('before()\n;(globalThis.GTE1_');
    const file = 'static/chunks/a.js';
    writeFileSync(join(distDir, file), output);
    await finish();
    const expected = [{ kind: 'deferred', hash: one }];
    expect(onReport).toHaveBeenCalledExactlyOnceWith(
      {
        client: new Map([[file, expected]]),
        server: new Map(),
        fallback: expected,
      },
      expect.objectContaining({ distDir, sourceFiles: [path] })
    );
  }
);

it.each([
  'const later = msg;',
  'let later = msg;',
  'var later = msg;',
  'const later = msg as typeof msg;',
  'let alias = msg as typeof msg; const later = alias! satisfies typeof msg;',
])(
  'follows an unmodified alias of the imported msg binding (%s)',
  (declaration) => {
    const { configure, site } = fixture(
      `import {msg} from 'gt-next'; ${declaration} later('Alias');`
    );
    const { load } = configure([
      { ...site("later('Alias')"), kind: 'deferred' },
    ]);
    expect(load()).toContain('globalThis.GTE1_');
  }
);

it.each([
  ["import * as GT from 'gt-next';", "GT.msg('Save')"],
  ["import * as GT from 'gt-next'; const save = GT.msg;", "save('Save')"],
])(
  'tracks a literal msg call through a namespace (%s)',
  (setup, expression) => {
    const { configure, site } = fixture(setup + expression);
    const { load } = configure([{ ...site(expression), kind: 'deferred' }]);
    expect(load()).toContain(`,${expression})`);
  }
);

function messageFixture(
  setup: string,
  expression: string,
  barrel: string,
  path = 'src/app/messages.js'
) {
  const { root, manifest, site, configure } = fixture(setup + expression);
  function addModule(file: string, source: string) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), source);
    manifest.files.push({
      path: file,
      digest: sha(source),
      sites: [],
      diagnostics: [],
    });
  }
  addModule(path, barrel);
  return {
    root,
    manifest,
    addModule,
    configure: () => configure([{ ...site(expression), kind: 'deferred' }]),
  };
}

it.each([
  [
    "export {msg} from 'gt-next'",
    "import {msg} from './messages';",
    "msg('Save')",
  ],
  [
    "export {msg as label} from 'gt-next'",
    "import {label as read} from './messages.js'; const save = read;",
    "save('Save')",
  ],
  [
    "import {msg as read} from 'gt-next'; export {read as label}",
    "import * as labels from './messages';",
    "labels.label('Save')",
  ],
  [
    "export * as labels from 'gt-next'",
    "import {labels} from './messages';",
    "labels.msg('Save')",
  ],
  [
    "import {msg} from 'gt-next'; export default msg",
    "import read from './messages';",
    "read('Save')",
  ],
])('tracks an explicitly forwarded msg (%s)', (barrel, setup, expression) => {
  const { configure } = messageFixture(setup, expression, barrel);
  expect(configure().load()).toContain(`,${expression})`);
});

it.each([
  "export {msg} from 'other'",
  "export {t as msg} from 'gt-next'",
  "export type {msg} from 'gt-next'",
  "export {type msg} from 'gt-next'",
  "export * from 'gt-next'",
  "export {msg} from './messages'",
  'export const msg = other',
  "import {msg} from 'gt-next'; msg = other; export {msg}",
])('rejects an unverified msg export (%s)', (barrel) => {
  const { configure } = messageFixture(
    "import {msg} from './messages';",
    "msg('Save')",
    barrel
  );
  expect(configure).toThrow(/offsets/);
});

it.each([
  ['./messages/', 'src/app/messages/index.js'],
  ['.', 'src/app/index.js'],
  ['..', 'src/index.js'],
])('follows a relative directory import from %s', (source, path) => {
  const { configure, manifest } = messageFixture(
    `import {msg} from '${source}';`,
    "msg('Save')",
    "export {msg} from 'gt-next'",
    path
  );
  manifest.scope.include.push(path);
  expect(configure().load()).toContain(",msg('Save'))");
});

it('rejects competing .mjs and directory modules for an extensionless import', () => {
  const { configure, addModule } = messageFixture(
    "import {msg} from './messages';",
    "msg('Save')",
    "export {msg} from 'gt-next'",
    'src/app/messages/index.js'
  );
  addModule('src/app/messages.mjs', 'export const msg = other');
  expect(configure).toThrow(/offsets/);
});

it('ignores a sibling JSON route directory when resolving a message module', () => {
  const { configure, addModule } = messageFixture(
    "import {msg} from './messages';",
    "msg('Save')",
    "export {msg} from 'gt-next'"
  );
  addModule('src/app/messages.json/route.js', 'export function GET() {}');
  expect(configure().load()).toContain(",msg('Save'))");
});

it('rejects an actual sibling JSON file when resolving a message module', () => {
  const { root, configure } = messageFixture(
    "import {msg} from './messages';",
    "msg('Save')",
    "export {msg} from 'gt-next'"
  );
  writeFileSync(join(root, 'src/app/messages.json'), '{}');
  expect(configure).toThrow(/offsets/);
});

it('does not resolve past an unlisted module with the same basename', () => {
  const { root, manifest, configure } = messageFixture(
    "import {msg} from './messages';",
    "msg('Save')",
    "export {msg} from 'gt-next'"
  );
  manifest.scope.exclude.push('src/app/messages.ts');
  writeFileSync(join(root, 'src/app/messages.ts'), 'export const msg = other');
  expect(configure).toThrow(/offsets/);
});

it('supports TypeScript auto-accessors with deferred tags', () => {
  const { configure, site } = fixture(
    "import { msg } from 'gt-next'; class Labels { accessor title = msg`Read later`; }"
  );
  const { load } = configure([
    { ...site('msg`Read later`'), kind: 'deferred' },
  ]);
  expect(load()).toContain('accessor title = (globalThis.GTE1_');
});

it.each([
  ["import { msg } from 'gt-next';", "msg('Read')", 'direct'],
  ["import { msg } from 'gt-next';", 'msg(runtime)', 'deferred'],
  ["import { msg } from 'gt-next';", "msg('one', 'two')", 'deferred'],
  [
    "import { msg } from 'gt-next'; let later = msg; later = other;",
    "later('Read')",
    'deferred',
  ],
  [
    "import { msg } from 'gt-next'; var later = msg; later = other;",
    "later('Read')",
    'deferred',
  ],
  ['const later = other as typeof msg;', "later('Read')", 'deferred'],
  ['const later = next; const next = later;', "later('Read')", 'deferred'],
  ["import * as GT from 'other';", "GT.msg('Read')", 'deferred'],
  ["import type * as GT from 'gt-next';", "GT.msg('Read')", 'deferred'],
  ["import * as GT from 'gt-next'; GT = other;", "GT.msg('Read')", 'deferred'],
  [
    "import * as GT from 'gt-next'; const render = GT => ",
    "GT.msg('Read')",
    'deferred',
  ],
  ["import * as GT from 'gt-next';", "GT['msg']('Read')", 'deferred'],
  ["import {msg} from 'gt-next';", "msg.msg('Read')", 'deferred'],
  ["import { msg } from 'other';", "msg('Read')", 'deferred'],
  ["import { jsx } from 'react/jsx-runtime';", "jsx('div')", 'deferred'],
  [
    "import { msg } from 'gt-next'; const globalThis = {};",
    "msg('Read')",
    'deferred',
  ],
])('rejects unsafe call spans for %s %s', (setup, expression, kind) => {
  const { configure, site } = fixture(setup + expression);
  expect(() => configure([{ ...site(expression), kind }])).toThrow(
    /offsets|unshadowed/
  );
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
  expect(onReport).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({
      fallback: [
        { hash: one, kind: 'unknown' },
        { hash: one, kind: 'deferred' },
      ],
    }),
    expect.objectContaining({ distDir, sourceFiles: [path] })
  );
  writeFileSync(join(distDir, 'server/a.js'), '');
  const [, helper] = output.split('function helper');
  assert.isDefined(helper);
  writeFileSync(join(distDir, 'static/chunks/a.js'), helper);
  await finish();
  expect(onReport).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({
      fallback: [
        { hash: two, kind: 'unknown' },
        { hash: one, kind: 'deferred' },
      ],
    }),
    expect.objectContaining({ distDir, sourceFiles: [path] })
  );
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
  assert.isDefined(client);
  assert.isDefined(server);
  writeFileSync(join(distDir, 'static/chunks/a.js'), client);
  writeFileSync(join(distDir, 'server/b.js'), server);
  await finish();
  expect(onReport).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ fallback: [{ kind: 'unknown', hash: one }] }),
    expect.objectContaining({ distDir, sourceFiles: [path] })
  );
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

it('checks configured exclusions and optional globs before, during and after a build', async () => {
  const { root, configure, manifest, onReport } = fixture();
  manifest.scope.include.push('optional/**/*.mts');
  manifest.scope.exclude.push('**/*.test.{ts,tsx}', '**/__tests__/**');
  mkdirSync(join(root, 'src/app/__tests__'));
  const excluded = ['src/app/a.test.tsx', 'src/app/__tests__/a.ts'];
  const ignored = [
    'src/app/.env.ts',
    'src/app/types.d.mts',
    'src/app/main.css',
  ];
  for (const name of [...excluded, ...ignored])
    writeFileSync(join(root, name), '');
  const { load, finish } = configure();
  for (const name of ignored) expect(load('other', name)).toBe('other');
  for (const name of excluded)
    expect(() => load('t`Reader`', name)).toThrow(
      /excluded translation source/
    );
  expect(() => load('', 'optional/a.mts')).toThrow(/Missing/);
  mkdirSync(join(root, 'optional'));
  writeFileSync(join(root, 'optional/a.mts'), '');
  await expect(finish()).rejects.toThrow(/optional\/a.mts/);
  expect(() => configure()).toThrow(/optional\/a.mts/);
  expect(onReport).not.toHaveBeenCalled();
});

it.each(['**/generated', '**/generated/**'])(
  'keeps directory exclusion %s consistent between manifest and loader',
  (pattern) => {
    const { root, configure, manifest } = fixture();
    const path = 'src/app/generated/utils.js';
    mkdirSync(join(root, 'src/app/generated'));
    writeFileSync(join(root, path), '');
    manifest.scope.exclude.push(pattern);
    const { load } = configure();
    expect(() => load('', path)).toThrow(/excluded translation source/);

    const helper = { path, digest: sha(''), sites: [], diagnostics: [] };
    manifest.files.push(helper);
    expect(() => configure()).toThrow(/manifest scope/);
    Object.assign(helper, { followed: true });
    expect(() => configure().load('', path)).toThrow(
      /excluded translation source/
    );
  }
);

it.each([
  ['src/app/**/*.js', '**/gen*'],
  ['src/app/generated/*.js', '**/generated'],
  ['src/app/generated/utils.js', '**/generated'],
  ['{index,src/app/generated/utils}.js', '**/generated'],
])(
  'respects the glob traversal base for %s excluding %s',
  (include, exclude) => {
    const { root, configure, manifest } = fixture();
    const path = 'src/app/generated/utils.js';
    mkdirSync(join(root, 'src/app/generated'));
    writeFileSync(join(root, path), '');
    manifest.scope.include.push(include);
    manifest.scope.exclude.push(exclude);
    expect(() => configure()).toThrow(/Missing extraction manifest entry/);
    manifest.files.push({ path, digest: sha(''), sites: [], diagnostics: [] });
    expect(configure().load('', path)).toBe('');
  }
);

it('still applies full file exclusions to a brace list of literal paths', () => {
  const { root, configure, manifest } = fixture();
  const path = 'src/app/generated/utils.js';
  mkdirSync(join(root, 'src/app/generated'));
  writeFileSync(join(root, path), '');
  manifest.scope.include.push('{index,src/app/generated/utils}.js');
  manifest.scope.exclude.push('**/generated/**');
  expect(() => configure().load('', path)).toThrow(
    /excluded translation source/
  );
});

it.each(['+', '@'])(
  'validates escaped directory %s(foo) against its literal disk path',
  (prefix) => {
    const { root, manifest, configure } = fixture();
    const dir = 'src/app/' + prefix + '(foo)';
    const pattern = 'src/app/\\' + prefix + '\\(foo\\)/**/*.jsx';
    manifest.scope.include = ['src/app/view.tsx', pattern];
    mkdirSync(join(root, dir));
    writeFileSync(join(root, dir, 'Title.jsx'), '');
    expect(() => configure()).toThrow(/Missing extraction manifest entry/);
    manifest.files.push({
      path: dir + '/Title.jsx',
      digest: sha(''),
      sites: [],
      diagnostics: [],
    });
    expect(configure().load('', dir + '/Title.jsx')).toBe('');
    rmSync(join(root, dir), { recursive: true });
    symlinkSync(join(root, 'src'), join(root, dir), 'junction');
    expect(() => configure()).toThrow(/symbolic link/);
  }
);

it('checks POSIX classes in source globs without relaxing literal paths', () => {
  const { root, configure, manifest } = fixture();
  manifest.scope.include.push('shared/[[:upper:]]*.jsx');
  mkdirSync(join(root, 'shared'));
  writeFileSync(join(root, 'shared/lower.jsx'), '');
  const { load } = configure();
  expect(load('lower', 'shared/lower.jsx')).toBe('lower');
  expect(() => load('', 'shared/Card.jsx')).toThrow(/Missing/);
  writeFileSync(join(root, 'shared/Card.jsx'), '');
  expect(() => configure()).toThrow(/Missing/);
});

it('anchors app and shared files to the verified workspace and checks shared edits', async () => {
  const { root, configure, file, manifest } = fixture(undefined, 'apps/web');
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ workspaces: ['apps/*', 'packages/*'] })
  );
  writeFileSync(join(root, 'apps/web/package.json'), '{}');
  manifest.scope.include.push('apps/web/src/**/*.ts');
  const { load, finish } = configure();
  expect(load()).toContain('globalThis.GTE1_');
  expect(() => load('', 'apps/web/src/new.ts')).toThrow(/Missing/);
  await expect(finish(root)).rejects.toThrow(/Next.js application/);
  writeFileSync(join(root, file.path), 'changed');
  await expect(finish()).rejects.toThrow(/Stale/);
  manifest.scope.project = 'apps/other';
  expect(() => configure()).toThrow(/workspace/);
});

it.each([
  '../escape/**',
  '/absolute/**',
  'C:/escape/**',
  'C:/[[:upper:]]*.js',
  'src/../[[:upper:]]*.jsx',
  'src/bad:name/*.js',
  'src\\..\\escape/**',
  '!src/**',
])('rejects invalid scope pattern %s', (input) => {
  const { configure, manifest } = fixture();
  manifest.scope.include.push(input);
  expect(() => configure()).toThrow(/project-relative|negative source/);
});

it('requires scope and rejects unrelated files and linked source roots', () => {
  const { configure, root, manifest } = fixture();
  symlinkSync(join(root, 'src'), join(root, 'linked'), 'junction');
  manifest.scope.include.push('linked/**/*.tsx');
  expect(() => configure()).toThrow(/symbolic link/);
  manifest.scope.include = ['other/**'];
  expect(() => configure()).toThrow(/manifest scope/);
  Reflect.deleteProperty(manifest, 'scope');
  expect(() => configure()).toThrow(/scope/);
});

it('instruments a followed helper outside the scan and rejects new linked sources', () => {
  const { configure, file, manifest, root } = fixture();
  Object.assign(file, { followed: true });
  manifest.scope.include = ['other/**/*.ts'];
  const { load } = configure();
  expect(load()).toContain('globalThis.GTE1_');
  mkdirSync(join(root, 'other'));
  symlinkSync(join(root, path), join(root, 'other/linked.ts'), 'file');
  expect(() => configure()).toThrow(/symbolic link/);
});

import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TranslationEvidenceReport } from '../../../experimental/evidence';
import { addEntry, associate, delivery } from '../associate';
import { instrumentImports } from '../importLoader';
import { withTranslationChunks } from '../../../experimental/config';
import { projectEntry, recordImports } from '../outputs';

const evidence = {
  root: resolve(
    import.meta.dirname,
    '../../../../../../tests/apps/test-apps-e2e/translation-chunks/fixture'
  ),
  manifestPath: 'manifest.json',
  sourceDirs: ['app', 'cards/src'],
};
type Reader = TranslationEvidenceReport['fallback'][number];
const segments = new Set(['app/layout', 'app/a/page', 'app/b/page']);
const direct = (...hashes: string[]): Reader[] =>
  hashes.map((hash) => ({ hash, kind: 'direct' }));

describe('translation delivery', () => {
  it('keeps each static and lazy consumer and deduplicates only layout descendants', () => {
    const root = delivery(),
      a = delivery(),
      both = delivery(),
      lazy = delivery();
    addEntry(root, 'app/layout', segments);
    addEntry(a, 'app/a/page', segments);
    addEntry(both, 'app/a/page', segments);
    addEntry(both, 'app/b/page', segments);
    lazy.sites.add('open');
    const { groups, packs } = associate(
      {
        client: new Map([
          ['layout', direct('shell')],
          ['one', direct('shell', 'mixed')],
          ['shared', direct('shared')],
          ['lazy', direct('mixed', 'child')],
        ]),
        server: new Map([
          ['ssr', direct('mixed')],
          ['rsc', direct('server')],
        ]),
        fallback: [],
      },
      new Map([
        ['layout', root],
        ['one', a],
        ['shared', both],
        ['lazy', lazy],
      ]),
      new Set(['shell', 'shared', 'mixed', 'child', 'server']),
      segments
    );
    expect(Object.fromEntries(groups)).toEqual({
      HOISTED: [],
      'app/layout': ['shell'],
      'app/a/page': ['shared', 'mixed'],
      'app/b/page': ['shared'],
    });
    expect(Object.fromEntries(packs)).toEqual({ open: ['mixed', 'child'] });
  });
  it('hoists only the uncertain hashes and every deferred message', () => {
    const a = delivery(),
      ambiguous = delivery();
    addEntry(a, 'app/a/page', segments);
    addEntry(ambiguous, 'app/b/page', segments);
    addEntry(ambiguous, 'app/@slot/page', segments);
    const inputs = new Map<string, Reader[]>([
      [
        'one',
        [
          ...direct('known', 'conflict', 'note', 'unknown'),
          { hash: 'clientNote', kind: 'deferred' },
        ],
      ],
      ['slot', direct('conflict')],
      ['orphan', direct('uncovered')],
    ]);
    const { groups } = associate(
      {
        client: inputs,
        server: new Map([['rsc', direct('unknown', 'missing')]]),
        fallback: [
          { hash: 'note', kind: 'deferred' },
          { hash: 'unknown', kind: 'unknown' },
          { hash: 'missing', kind: 'unknown' },
        ],
      },
      new Map([
        ['one', a],
        ['slot', ambiguous],
      ]),
      new Set([
        'known',
        'clientNote',
        'note',
        'unknown',
        'missing',
        'uncovered',
        'conflict',
        'absent',
      ]),
      segments
    );
    expect(groups.get('HOISTED')).toEqual([
      'clientNote',
      'note',
      'unknown',
      'missing',
      'uncovered',
      'conflict',
      'absent',
    ]);
    expect(groups.get('app/a/page')).toEqual(['known']);
  });
  it('keeps import projections intact and distinguishes repeated sites without changing computed imports', () => {
    const code =
      "export function run(){ const a = import('./x').then(({label})=>label);const b=import('./x');const c=import(path) }";
    const out = instrumentImports(code, 'app/view.ts');
    expect(out).toEqual(instrumentImports(code, 'app/view.ts'));
    expect(out).toContain("import('./x').then(({label})=>label))");
    expect(out).toContain('const c=import(path)');
    expect(new Set(out.match(/gt_[a-f0-9]{24}/g)).size).toEqual(2);
  });
  it('preserves CommonJS exports and defers effectful projections until after the join', () => {
    const cjs = "module.exports = () => import('./Helper')";
    expect(instrumentImports(cjs, 'app/helper.js')).toBe(cjs);
    for (const params of [
      '{ label, value = label(t) }',
      '{ [label(t)]: value }',
    ]) {
      const code = `export const a = () => import('./x').then((${params})=>value)`;
      expect(instrumentImports(code, 'app/view.ts')).toContain(
        "import('./x')).then("
      );
    }
  });

  it('hoists module-scope preloads and awaits while joining lazy factories', () => {
    const startup =
      "export const preload = import('./early').then(x => x.label); await import('./boot');";
    const code =
      startup +
      "const A = lazy(() => import('./A')); const B = dynamic(() => import('./B'));";
    const output = instrumentImports(code, 'app/view.ts');
    expect(output.startsWith(startup)).toBe(true);
    expect(output.match(/gt_[a-f0-9]{24}/g)).toHaveLength(2);
  });

  it('marks shared computed loaders uncovered in either discovery order', () => {
    const calls = new Map();
    const literal = 'join("gt_0123456789abcdef01234567",a.A(23))';
    for (const code of [
      literal,
      'a.f(["./x.js",23,"./y.js",24],2).import(path)',
      literal,
    ]) {
      recordImports(code, calls, new Map(), new Map());
    }
    expect(calls.get('23').uncovered).toBe(true);
    expect(calls.get('24').uncovered).toBe(true);
  });

  it('accepts only workspace prefixes matching the nested project directory', () => {
    const project = '/repo/apps/store';
    expect(projectEntry('[project]/apps/store/app/page', project)).toBe(
      'app/page'
    );
    expect(projectEntry('[project]/store/src/app/shop/page', project)).toBe(
      'src/app/shop/page'
    );
    expect(projectEntry('[project]/app/layout', project)).toBe('app/layout');
    expect(projectEntry('[project]/apps/app/app/page', '/repo/apps/app')).toBe(
      'app/page'
    );
    expect(projectEntry('[project]/other/app/page', project)).toBe('');
    expect(
      projectEntry('[project]/apps/store/app/page', project, '/repo')
    ).toBe('app/page');
    expect(projectEntry('[project]/elsewhere/app/page', project, '/repo')).toBe(
      ''
    );
  });

  it('rejects invalid segment lists when loading the config', () => {
    const options = {
      segments: 'app/page',
      catalogs: {},
      ...evidence,
    };
    // @ts-expect-error A JavaScript caller supplied a string instead of an array.
    expect(() => withTranslationChunks({}, options)).toThrow(/segments/);
  });

  it.each([
    new Map([['hello', 'Bonjour']]),
    { fr: new Map([['hello', 'Bonjour']]) },
    { fr: { hello: () => 'Bonjour' } },
    { fr: { hello: [{ c: undefined }] } },
    { fr: { hello: [NaN] } },
    { fr: { hello: 1n } },
  ])('rejects lossy catalogs at config load (case %#)', (catalogs) => {
    const options = {
      segments: ['app/page'],
      ...evidence,
      catalogs,
    };
    // @ts-expect-error A JavaScript caller supplied an invalid catalog.
    expect(() => withTranslationChunks({}, options)).toThrow(/catalogs/);
  });

  it('accepts shared JSON values without treating them as a cycle', () => {
    const shared = { t: 'strong', c: 'Bonjour' };
    const options = {
      segments: ['app/page'],
      ...evidence,
      catalogs: { fr: { hello: [shared, shared], empty: null, flag: false } },
    };
    expect(() => withTranslationChunks({}, options)).not.toThrow();
    Object.assign(shared, { c: shared });
    expect(() => withTranslationChunks({}, options)).toThrow(/catalogs.fr/);
  });

  it('tracks the whole synchronous load group, and retains evidence of unknown consumers', () => {
    const calls = new Map(),
      loads = new Map(),
      paths = new Map();
    const id = 'gt_0123456789abcdef01234567';
    recordImports(
      'join("' +
        id +
        '",a.A(23)),23,a=>{a.v(b=>Promise.all(["static/chunks/a.js","static/chunks/b.js"].map(b=>a.l(b))).then(()=>b(1)))}',
      calls,
      loads,
      paths
    );
    expect(calls.get('23')).toEqual({ ...delivery(), sites: new Set([id]) });
    expect(loads.get('23')).toEqual(
      new Set(['static/chunks/a.js', 'static/chunks/b.js'])
    );
    expect(paths.size).toEqual(0);
    recordImports('a.A(23);other("static/chunks/b.js")', calls, loads, paths);
    expect(calls.get('23').uncovered).toBe(true);
    expect(paths.get('static/chunks/b.js')).toEqual({
      ...delivery(),
      uncovered: true,
    });
  });
});

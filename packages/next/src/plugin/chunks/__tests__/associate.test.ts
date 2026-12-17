import { describe, expect, it } from 'vitest';
import type { TranslationEvidenceReport } from '../../../experimental/evidence';
import { addEntry, associate, delivery } from '../associate';
import { instrumentImports } from '../importLoader';
import { projectEntry, recordImports } from '../outputs';

type Reader = TranslationEvidenceReport['fallback'][number];
const segments = new Set(['app/layout', 'app/a/page', 'app/b/page']);
const noHosts = new Map<string, Set<string>>();
const direct = (...hashes: string[]): Reader[] =>
  hashes.map((hash) => ({ hash, kind: 'direct' }));

describe('translation delivery', () => {
  it('keeps each static and lazy consumer and deduplicates only layout descendants', () => {
    const root = delivery(),
      a = delivery(),
      both = delivery(),
      lazy = delivery();
    addEntry(root, 'app/layout', segments, noHosts);
    addEntry(a, 'app/a/page', segments, noHosts);
    addEntry(both, 'app/a/page', segments, noHosts);
    addEntry(both, 'app/b/page', segments, noHosts);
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
      segments,
      noHosts
    );
    expect(Object.fromEntries(groups)).toEqual({
      HOISTED: [],
      'app/layout': ['shell'],
      'app/a/page': ['shared', 'mixed'],
      'app/b/page': ['shared'],
    });
    expect(Object.fromEntries(packs)).toEqual({ open: ['mixed', 'child'] });
  });

  it.each(['loading', 'error', 'not-found'])(
    'assigns %s to the nearest enclosing layout, skipping the sibling page',
    (kind) => {
      const parent = 'src/app/(shop)/layout';
      const nested = 'src/app/(shop)/items/layout';
      const ids = new Set([parent, nested, 'src/app/(shop)/items/page']);
      const path = delivery();
      addEntry(path, 'src/app/(shop)/items/' + kind, ids, noHosts);
      addEntry(path, 'src/app/(shop)/items/[id]/' + kind, ids, noHosts);
      expect(path).toEqual({ ...delivery(), segments: new Set([nested]) });
      addEntry(path, 'src/app/(shop)/items-old/' + kind, ids, noHosts);
      expect(path.segments).toEqual(new Set([parent, nested]));

      const unowned = delivery();
      addEntry(unowned, 'app/a/' + kind, new Set(['app/a/page']), noHosts);
      expect(unowned.uncovered).toBe(true);
    }
  );

  it.each([
    'app/not-found',
    'src/app/not-found',
    'app/global-not-found',
    'src/app/items/not-found',
    'app/items/@aside/not-found',
    'app/items/(.)photo/not-found',
    'app/items/%40aside/not-found',
    'app/items/default',
  ])('keeps %s global even with root and sibling segments', (entry) => {
    const path = delivery();
    const ids = new Set([
      'app/layout',
      'src/app/layout',
      'src/app/items/page',
      'app/items/layout',
    ]);
    addEntry(
      path,
      entry,
      ids,
      new Map([['app/items/layout', new Set(['aside'])]])
    );
    expect(path).toEqual({ ...delivery(), uncovered: true });
  });

  it('retains lazy copies and vetoes uncovered chunks and hashes shared with a nested 404', () => {
    const layout = 'app/items/layout';
    const ids = new Set([layout, 'app/items/page']);
    const covered = delivery(),
      mixed = delivery(),
      lazy = delivery();
    for (const path of [covered, mixed])
      addEntry(path, 'app/items/not-found', ids, noHosts);
    addEntry(mixed, 'app/not-found', ids, noHosts);
    lazy.sites.add('open');
    const { groups, packs } = associate(
      {
        client: new Map([
          ['covered', direct('local', 'shared', 'deferred', 'unknown')],
          ['mixed', direct('shared', 'uncovered')],
          ['lazy', direct('local', 'shared')],
        ]),
        server: new Map(),
        fallback: [
          { hash: 'deferred', kind: 'deferred' },
          { hash: 'unknown', kind: 'unknown' },
        ],
      },
      new Map([
        ['covered', covered],
        ['mixed', mixed],
        ['lazy', lazy],
      ]),
      new Set(['local', 'shared', 'uncovered', 'deferred', 'unknown']),
      ids,
      noHosts
    );
    expect(Object.fromEntries(groups)).toEqual({
      HOISTED: ['shared', 'uncovered', 'deferred', 'unknown'],
      [layout]: ['local'],
      'app/items/page': [],
    });
    expect(Object.fromEntries(packs)).toEqual({ open: ['local'] });
  });

  it('keeps a public escaped underscore under its verified layout', () => {
    const path = delivery();
    const layout = 'app/other/layout';
    addEntry(path, 'app/other/%5Fdetails/page', new Set([layout]), noHosts);
    expect(path).toEqual({ ...delivery(), segments: new Set([layout]) });
  });

  it.each([
    'app/global-error',
    'app/_private/page',
    'app/%40slot/page',
    'app/a%5Fdetails/page',
    'app/%5Fdetails%2Fother/page',
    'app/a/template',
    'app/a/not-found',
    'app/a/@aside/loading',
    'app/a/(.)modal/error',
    'app/a/(..)(..)modal/loading',
    'app/a/(...)modal/error',
    'app/a/unknown',
  ])('hoists a covered fallback chunk shared with %s', (entry) => {
    const path = delivery();
    addEntry(path, entry, segments, noHosts);
    addEntry(path, 'app/loading', segments, noHosts);
    expect(path).toEqual({
      ...delivery(),
      segments: new Set(['app/layout']),
      uncovered: true,
    });
  });

  it('retains an unknown loader even when all static consumers are covered', () => {
    const paths = new Map<string, ReturnType<typeof delivery>>();
    const file = 'static/chunks/view.js';
    const path = delivery();
    paths.set(file, path);
    addEntry(path, 'app/a/error', segments, noHosts);
    addEntry(path, 'app/a/page', segments, noHosts);
    recordImports(
      'other("static/chunks/view.js")',
      new Map(),
      new Map(),
      paths
    );
    const { groups } = associate(
      {
        client: new Map([[file, direct('shared')]]),
        server: new Map(),
        fallback: [],
      },
      paths,
      new Set(['shared']),
      segments,
      noHosts
    );
    expect(groups.get('HOISTED')).toEqual(['shared']);
  });

  it('hoists only the uncertain hashes and every deferred message', () => {
    const a = delivery(),
      ambiguous = delivery();
    addEntry(a, 'app/a/page', segments, noHosts);
    addEntry(ambiguous, 'app/b/page', segments, noHosts);
    addEntry(ambiguous, 'app/@slot/page', segments, noHosts);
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
      segments,
      noHosts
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

  it.each(['export const methods =', 'export class Methods'])(
    'keeps computed method keys in the enclosing scope for %s',
    (declaration) => {
      const key = "[register('startup', import('./Startup'))]";
      const method =
        key + "(value = import('./default')) { return import('./lazy') }";
      const output = instrumentImports(
        declaration + ' { ' + method + ' }',
        'app/view.ts'
      );
      expect(output).toContain(key);
      expect(output.match(/gt_[a-f0-9]{24}/g)).toHaveLength(2);
      const nested = instrumentImports(
        'export function make(){ return { ' + method + ' } }',
        'app/view.ts'
      );
      expect(nested.match(/gt_[a-f0-9]{24}/g)).toHaveLength(3);
    }
  );

  it('keeps parameter decorator imports at startup while joining parameter defaults', () => {
    const decorator = "@register(import('./Startup'))";
    const code =
      'export class View { method(' +
      decorator +
      " name = import('./Default')) { return import('./Action'); } }";
    const output = instrumentImports(code, 'app/view.ts');
    expect(output).toContain(decorator);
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
    expect(
      projectEntry('[project]/apps/store/app/page', project, undefined)
    ).toBe('app/page');
    expect(
      projectEntry('[project]/store/src/app/shop/page', project, undefined)
    ).toBe('src/app/shop/page');
    expect(projectEntry('[project]/app/layout', project, undefined)).toBe(
      'app/layout'
    );
    expect(
      projectEntry('[project]/apps/app/app/page', '/repo/apps/app', undefined)
    ).toBe('app/page');
    expect(projectEntry('[project]/other/app/page', project, undefined)).toBe(
      ''
    );
    expect(
      projectEntry('[project]/apps/store/app/page', project, '/repo')
    ).toBe('app/page');
    expect(projectEntry('[project]/elsewhere/app/page', project, '/repo')).toBe(
      ''
    );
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

describe('named slot ownership', () => {
  const host = 'app/hub/layout',
    outer = 'app/layout';
  const hosts = new Map([[host, new Set(['header'])]]);
  const local = 'app/hub/@panel/a/layout',
    page = 'app/hub/@panel/a/page';
  const ids = new Set([host, local, page]);
  it.each([
    ['@panel/a/page', page],
    ['@panel/a/layout', local],
    ['@panel/a/loading', local],
    ['@panel/a/error', local],
    ['@panel/a/[id]/page', local],
    ['@header/page', host],
    ['@header/loading', host],
    ['@header/(group)/[id]/error', host],
  ])('chooses the closest proven owner of %s', (entry, owner) => {
    const path = delivery();
    addEntry(path, 'app/hub/' + entry, ids, hosts);
    expect(path).toEqual({ ...delivery(), segments: new Set([owner]) });
  });

  it('skips an unproven host and uses only a strict outer layout when present', () => {
    const miss = delivery(),
      hit = delivery();
    addEntry(miss, 'app/hub/@panel/loading', ids, hosts);
    addEntry(hit, 'app/hub/@panel/loading', new Set([...ids, outer]), hosts);
    expect(miss.uncovered).toBe(true);
    expect(hit).toEqual({ ...delivery(), segments: new Set([outer]) });
  });

  it('retains a slot-local copy beside an unproven host and hoists a mixed reader', () => {
    const shared = delivery(),
      other = delivery();
    const provenPage = 'app/hub/@header/page';
    const enrolled = new Set([...ids, provenPage]);
    const paths = new Map([
      ['shared', shared],
      ['other', other],
    ]);
    addEntry(shared, host, enrolled, hosts);
    addEntry(shared, page, enrolled, hosts);
    addEntry(shared, provenPage, enrolled, hosts);
    addEntry(other, 'app/hub/@panel/default', ids, hosts);
    const { groups } = associate(
      {
        client: new Map([
          ['shared', direct('covered', 'mixed')],
          ['other', direct('mixed')],
        ]),
        server: new Map(),
        fallback: [],
      },
      paths,
      new Set(['covered', 'mixed']),
      enrolled,
      hosts
    );
    expect(Object.fromEntries(groups)).toEqual({
      HOISTED: ['mixed'],
      [host]: ['covered'],
      [page]: ['covered'],
      [local]: [],
      [provenPage]: [],
    });
  });

  it.each([
    'hub/@header/(.)photo/page',
    'hub/@header/(..)photo/error',
    'hub/@header/(...)/loading',
    'hub/@header/default',
    'hub/@header/not-found',
    'hub/@header/a/@sub/page',
    'hub/@header/global-error',
    'hub/@header/template',
    'hub/@header/_not-found/page',
    'hub/@children/page',
    'hub/@params/page',
    'hub/@__proto__/page',
    'hub/@then/page',
    'hub/@header%2Fother/page',
    'hub/@header/%5Fdetails/page',
    'hub/@header//page',
    'hub/@/page',
    'hub/@header/../page',
    'unknown/@header/page',
  ])('vetoes a shared chunk for %s even with an outer layout', (entry) => {
    const path = delivery();
    addEntry(path, page, ids, hosts);
    addEntry(path, 'app/' + entry, new Set([...ids, outer]), hosts);
    expect(path.uncovered).toBe(true);
  });
});

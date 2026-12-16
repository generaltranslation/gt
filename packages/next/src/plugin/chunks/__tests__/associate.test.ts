import { describe, expect, it } from 'vitest';
import { addEntry, associate, delivery, type Reader } from '../associate';
import { instrumentImports } from '../importLoader';
import { recordImports } from '../outputs';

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
      new Map([
        ['layout', direct('shell')],
        ['one', direct('shell', 'mixed')],
        ['shared', direct('shared')],
        ['lazy', direct('mixed', 'child')],
      ]),
      direct('mixed', 'server'),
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
          ...direct('known', 'conflict', 'note'),
          { hash: 'clientNote', kind: 'deferred' },
        ],
      ],
      ['slot', direct('conflict')],
      ['orphan', direct('uncovered')],
    ]);
    const { groups } = associate(
      inputs,
      [
        { hash: 'note', kind: 'deferred' },
        { hash: 'unknown', kind: 'unknown' },
      ],
      new Map([
        ['one', a],
        ['slot', ambiguous],
      ]),
      new Set([
        'known',
        'clientNote',
        'note',
        'unknown',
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
      'uncovered',
      'conflict',
      'absent',
    ]);
    expect(groups.get('app/a/page')).toEqual(['known']);
  });
  it('keeps import projections intact and distinguishes repeated sites without changing computed imports', () => {
    const code =
      "const a = import('./x').then(({label})=>label);const b=import('./x');const c=import(path)";
    const out = instrumentImports(code, 'app/view.ts');
    expect(out).toEqual(instrumentImports(code, 'app/view.ts'));
    expect(out).toContain("import('./x').then(({label})=>label))");
    expect(out).toContain('const c=import(path)');
    expect(new Set(out.match(/gt_[a-f0-9]{24}/g)).size).toEqual(2);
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

import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { compare, type Comparison, type Row } from '../shared/comparison.ts';
import { gtBytes } from '../shared/summary.ts';
import { BUNDLE_KINDS, type BundleKind } from '../shared/types.ts';
import { formatBytes, formatDelta, formatPercent } from './format.ts';
import { GTMark, SearchIcon } from './Shell.tsx';
import { buildTree, findNode } from './tree.ts';
import { Treemap } from './Treemap.tsx';
import '../../brand/gt-brand.css';
import './styles.css';
import './comparison.css';

const labels: Record<string, string> = {
  'next-app': 'Next.js',
  'tanstack-start': 'TanStack Start',
  'vite-react': 'Vite React',
  'vite-vue': 'Vite Vue',
};
const kinds = { client: 'Browser', server: 'Server', edge: 'Edge' };

function Delta({ before, after }: { before: number; after: number }) {
  const change = after - before;
  return (
    <span className={change > 0 ? 'growth' : change < 0 ? 'saving' : 'steady'}>
      {formatDelta(change) ?? 'No change'}
    </span>
  );
}

function Columns({ children }: { children: ReactNode }) {
  return (
    <div className='ledger columns'>
      <span>{children}</span>
      <span className='before'>Before</span>
      <span className='after'>After</span>
      <span>Change</span>
    </div>
  );
}

function Sizes({
  before,
  after,
  scale,
}: {
  before: number;
  after: number;
  scale?: number;
}) {
  return (
    <>
      {scale !== undefined && (
        <span className='bars' aria-hidden='true'>
          <i style={{ width: `${(100 * before) / scale}%` }} />
          <i style={{ width: `${(100 * after) / scale}%` }} />
        </span>
      )}
      <span className='before' title={`${before} B`}>
        <span className='sr'>Before </span>
        {formatBytes(before)}
      </span>
      <span className='after' title={`${after} B`}>
        <span className='sr'>After </span>
        {formatBytes(after)}
      </span>
      <Delta before={before} after={after} />
    </>
  );
}

const bandColors = [
  'var(--accent)',
  '#359d98',
  '#9562d7',
  '#da9636',
  '#cd6685',
  '#799a45',
  '#83889a',
];

function PackageFlow({
  packages,
  pkg,
  select,
}: {
  packages: Row['packages'];
  pkg: string;
  select: (name: string) => void;
}) {
  const height = packages.length * 50;
  const scale = 39 / Math.max(1, ...packages.map((p) => p.after));
  let y =
    (height - packages.reduce((total, p) => total + p.after * scale, 0)) / 2;
  return (
    <aside className='packages'>
      <div className='line'>
        <h3>Package flow</h3>
        <button className='reset' onClick={() => select('')}>
          All packages
        </button>
      </div>
      <div className='stream'>
        <svg
          aria-hidden='true'
          viewBox={`0 0 100 ${height}`}
          preserveAspectRatio='none'
        >
          {packages.map(({ name, after }, i) => {
            const width = after * scale;
            const start = y;
            y += width;
            const end = i * 50 + 25 - width / 2;
            return (
              <path
                key={name}
                fill={bandColors[i % bandColors.length]}
                opacity={!pkg || name === pkg ? 0.95 : 0.45}
                onClick={() => select(name)}
                d={`M0 ${start} C46 ${start} 54 ${end} 100 ${end} v${width} C54 ${end + width} 46 ${start + width} 0 ${start + width} Z`}
              >
                <title>
                  {name} · {formatBytes(after)}
                </title>
              </path>
            );
          })}
        </svg>
        <div>
          {packages.map(({ name, before, after }, i) => (
            <button
              key={name}
              aria-pressed={pkg === name}
              title={name}
              aria-label={`${name}, before ${before} bytes, after ${after} bytes`}
              style={{ borderLeftColor: bandColors[i % bandColors.length] }}
              onClick={() => select(name)}
            >
              <b>{name.replace('@generaltranslation/', '')}</b>
              <span>
                {formatBytes(after)} <Delta before={before} after={after} />
              </span>
            </button>
          ))}
        </div>
      </div>
      <p>
        Band width shows size after the change. Select a package to inspect its
        files.
      </p>
    </aside>
  );
}

function fileKey(file: Row['files'][number]) {
  return `${file.package}/${file.path}`;
}

function Inspector({ row }: { row: Row }) {
  const packages = useMemo(
    () => [...row.packages].sort((a, b) => b.after - a.after),
    [row]
  );
  const [zoom, setZoom] = useState(row.packages[0]?.name ?? '');
  const [query, setQuery] = useState('');
  const [changed, setChanged] = useState(false);
  const [byChange, setByChange] = useState(false);
  const [selected, setSelected] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const measure = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const observer = new window.ResizeObserver(() =>
      setWidth(element.clientWidth)
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const pkg = packages.find(
    (p) => p.name === zoom || zoom.startsWith(p.name + '/')
  );
  const before = pkg?.before ?? gtBytes(row.base);
  const after = pkg?.after ?? gtBytes(row.head);
  const files = row.files.filter((f) => !pkg || f.package === pkg.name);
  const count = files.filter((f) => f.change).length;
  const search = query.trim().toLowerCase();
  const visible = files.filter((f) => {
    const id = fileKey(f);
    return (
      (!changed || f.change !== 0) &&
      (!zoom || id.startsWith(zoom + '/')) &&
      id.toLowerCase().includes(search)
    );
  });
  if (byChange) visible.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const changes = new Map(visible.map((f) => [fileKey(f), f.change]));
  const file = visible.find((f) => fileKey(f) === selected);
  const select = (key: string) => setSelected(key === selected ? '' : key);
  function selectTile(key: string) {
    select(key);
    const container = list.current;
    const index = visible.findIndex((f) => fileKey(f) === key);
    const row = container?.children[index];
    if (row && container) {
      container.scrollTop +=
        row.getBoundingClientRect().top - container.getBoundingClientRect().top;
    }
  }
  function navigate(key: string) {
    if (!pkg || !key.startsWith(pkg.name + '/')) {
      setQuery('');
      setChanged(false);
      setByChange(false);
    }
    setSelected('');
    setZoom(key);
  }
  const folder =
    pkg && zoom !== pkg.name ? zoom.slice(pkg.name.length + 1) : '';
  return (
    <>
      <div className='inspect'>
        <PackageFlow
          packages={packages}
          pkg={pkg?.name ?? ''}
          select={navigate}
        />
        <section className='inspector'>
          <h3 aria-live='polite'>{pkg?.name ?? 'All packages'}</h3>
          <div className='line summary'>
            <span>
              {formatBytes(before)} → <b>{formatBytes(after)}</b>{' '}
              <Delta before={before} after={after} />
            </span>
            <small>
              {files.length} {files.length === 1 ? 'file' : 'files'} · {count}{' '}
              changed
            </small>
          </div>
          <div className='line tools'>
            <label className='search'>
              <SearchIcon />
              <input
                type='search'
                aria-label='Find a file'
                placeholder='Find a file'
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelected('');
                }}
              />
            </label>
            <div className='switch' role='group' aria-label='Files to show'>
              {[false, true].map((v) => (
                <button
                  key={String(v)}
                  aria-pressed={changed === v}
                  onClick={() => {
                    setChanged(v);
                    setByChange(v);
                    setSelected('');
                  }}
                >
                  {v ? 'Changed' : 'All files'}
                </button>
              ))}
            </div>
          </div>
          {pkg && folder && (
            <button className='reset' onClick={() => navigate(pkg.name)}>
              Clear folder: {folder} ×
            </button>
          )}
          <Columns>
            <button
              className='reset'
              onClick={() => setByChange(!byChange)}
              title='Sort by size or absolute change'
            >
              {visible.length} {visible.length === 1 ? 'file' : 'files'} ·{' '}
              {byChange ? 'Change' : 'Size'} ↓
            </button>
          </Columns>
          <div
            key={`${zoom}:${search}:${changed}:${byChange}`}
            className='files'
            ref={list}
          >
            {visible.map((f) => {
              const id = fileKey(f);
              const path = f.path.split('/');
              const name = path.pop();
              return (
                <button
                  className='ledger'
                  key={id}
                  aria-pressed={selected === id}
                  title={id}
                  onClick={() => select(id)}
                >
                  <span className='path'>
                    {name}
                    <small>
                      {!pkg && `${f.package}/`}
                      {path.join('/')}
                      {!f.before ? ' · Added' : !f.after ? ' · Removed' : ''}
                    </small>
                  </span>
                  <Sizes before={f.before} after={f.after} />
                </button>
              );
            })}
            {!visible.length && (
              <p>
                {changed && !count
                  ? 'No changes. Select All files to inspect this build.'
                  : 'No files match these filters.'}
              </p>
            )}
          </div>
        </section>
      </div>
      <div className='gt-hatch' />
      <div className='line map-head'>
        <h3>Bundle maps</h3>
        <div>
          <button className='reset' onClick={() => navigate('')}>
            All packages
          </button>
          {pkg && (
            <>
              {' '}
              /{' '}
              <button className='reset' onClick={() => navigate(pkg.name)}>
                {pkg.name}
              </button>
            </>
          )}
          {folder && ` / ${folder}`}
        </div>
      </div>
      <div className='maps'>
        {[row.base, row.head].map((bundle, i) => {
          const modules = bundle.modules.filter((m) => changes.has(m.id));
          const root = findNode(
            buildTree(modules, i ? row.base.modules : null, zoom),
            zoom
          );
          return (
            <div key={i} ref={i === 0 ? measure : undefined}>
              <h3>
                {i ? 'After' : 'Before'}{' '}
                <span>{formatBytes(root?.bytes ?? 0)}</span>
              </h3>
              {root && root.bytes ? (
                <Treemap
                  key={`${zoom}:${query}:${changed}`}
                  root={root}
                  width={width}
                  height={Math.min(320, Math.max(200, width * 0.75))}
                  totalBytes={bundle.totalBytes}
                  query=''
                  onZoom={navigate}
                  selection={{ key: selected, onSelect: selectTile, changes }}
                />
              ) : (
                <p>
                  {visible.length ? 'Not in this build.' : 'No files to show.'}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <div className='line legend'>
        {file ? (
          <button className='reset' onClick={() => setSelected('')}>
            {selected} · {file.before} B → {file.after} B ×
          </button>
        ) : (
          <p>Click a folder to zoom both maps or a file to highlight it.</p>
        )}
        <p>
          <span className='saving'>■ Smaller</span> ·{' '}
          <span className='growth'>■ Larger</span> · Each map fills its own
          area.
        </p>
      </div>
    </>
  );
}

function Details({ row }: { row: Row }) {
  const before = gtBytes(row.base);
  return (
    <>
      <div className='gt-hatch' />
      <section className='gt-row breakdown'>
        <div className='line'>
          <h2>
            {labels[row.example]} <span>/ {kinds[row.kind]}</span>
          </h2>
          <div className='impact'>
            <Delta before={before} after={gtBytes(row.head)} />
            {before > 0 && row.delta !== 0 && (
              <span>
                {formatPercent(Math.abs(row.delta), before)}{' '}
                {row.delta < 0 ? 'smaller' : 'larger'}
              </span>
            )}
          </div>
        </div>
        {row.packages.length ? (
          <Inspector row={row} />
        ) : (
          <p>No GT code in either build.</p>
        )}
      </section>
      <section className='gt-row totals'>
        <h2>Whole bundle</h2>
        <p>Includes the app, GT and all other dependencies.</p>
        <Columns>Measurement</Columns>
        {(
          [
            ['totalBytes', 'JavaScript'],
            ['gzipBytes', 'Gzip'],
            ['unmappedBytes', 'Unmapped'],
          ] as const
        ).map(([key, label]) => (
          <div className='ledger' key={key}>
            <span>{label}</span>
            <Sizes before={row.base[key]} after={row.head[key]} />
          </div>
        ))}
      </section>
    </>
  );
}

export function Explorer({ base, head, pr }: Comparison & { pr: string }) {
  const [kind, setKind] = useState<BundleKind>('client');
  const [example, setExample] = useState('');
  const bundles = useMemo(() => compare(base, head), [base, head]);
  const rows = bundles.filter((r) => r.kind === kind);
  const row = rows.find((r) => r.example === example) ?? rows[0];
  const max = Math.max(
    1,
    ...rows.flatMap((r) => [gtBytes(r.base), gtBytes(r.head)])
  );
  return (
    <main className='gt-frame comparison'>
      <header className='gt-nav'>
        <a className='gt-mark' href='https://generaltranslation.com'>
          <GTMark />
          General Translation
        </a>
        <a
          className='pr-link'
          href={`https://github.com/generaltranslation/gt/pull/${pr}`}
        >
          PR #{pr} ↗
        </a>
        <span className='gt-cross bl' />
        <span className='gt-cross br' />
      </header>
      <section className='gt-row overview'>
        <div className='line'>
          <h1>Bundle comparison</h1>
          <div className='switch' role='group' aria-label='Bundle type'>
            {BUNDLE_KINDS.filter((k) => bundles.some((b) => b.kind === k)).map(
              (k) => (
                <button
                  key={k}
                  aria-pressed={k === kind}
                  onClick={() => setKind(k)}
                >
                  {kinds[k]}
                </button>
              )
            )}
          </div>
        </div>
        <p>Minified GT JavaScript across all chunks, before compression.</p>
        <div className='revisions'>
          <span>
            Base <code>{base.sha.slice(0, 8)}</code>
          </span>{' '}
          →{' '}
          <span>
            PR merge <code>{head.sha.slice(0, 8)}</code>
          </span>
        </div>
        <Columns>Example app</Columns>
        {rows.map((r) => (
          <button
            className='ledger'
            key={r.example}
            aria-pressed={row === r}
            onClick={() => setExample(r.example)}
          >
            <span>{labels[r.example]}</span>
            <Sizes
              before={gtBytes(r.base)}
              after={gtBytes(r.head)}
              scale={max}
            />
          </button>
        ))}
        <span className='gt-cross bl' />
        <span className='gt-cross br' />
      </section>
      {row && <Details key={row.example + kind} row={row} />}
    </main>
  );
}

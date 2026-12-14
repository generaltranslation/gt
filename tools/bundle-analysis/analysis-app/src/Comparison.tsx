import { useCallback, useState } from 'react';
import { compare, type Comparison, type Row } from '../shared/comparison.ts';
import { gtBytes, packageSizes } from '../shared/summary.ts';
import { formatBytes, formatDelta } from './format.ts';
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

function Delta({ bytes }: { bytes: number }) {
  return (
    <strong className={bytes > 0 ? 'growth' : bytes < 0 ? 'saving' : ''}>
      {formatDelta(bytes) ?? 'No change'}
    </strong>
  );
}

function Packages({
  row,
  selected,
  select,
}: {
  row: Row;
  selected: string;
  select: (name: string) => void;
}) {
  const before = new Map(
    packageSizes(row.base).map((pkg) => [pkg.name, pkg.bytes])
  );
  const after = new Map(
    packageSizes(row.head).map((pkg) => [pkg.name, pkg.bytes])
  );
  const groups = Array.from(
    new Set([...before.keys(), ...after.keys()]),
    (name) => {
      const from = before.get(name) ?? 0;
      const to = after.get(name) ?? 0;
      return { name, to, change: to - from };
    }
  ).sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || b.to - a.to);
  const changed = groups.some((g) => g.change);
  const weight = (group: (typeof groups)[number]) =>
    changed ? Math.abs(group.change) : group.to;
  const sum = groups.reduce((n, g) => n + weight(g), 0);
  const height = groups.length * 48;
  const scale = Math.min(
    120 / Math.max(1, sum),
    40 / Math.max(1, ...groups.map(weight))
  );
  let y = (height - sum * scale) / 2;
  return (
    <>
      <p>
        GT: {formatBytes(gtBytes(row.base))} → {formatBytes(gtBytes(row.head))}.{' '}
        {changed
          ? 'Wider bands show larger package changes.'
          : 'No net package changes. Bands show package size.'}
      </p>
      <div className='flow'>
        <div className='origin'>
          <Delta bytes={row.delta} />
          <small>Net GT change</small>
        </div>
        <svg
          aria-hidden='true'
          width='100%'
          height={height}
          viewBox={`0 0 100 ${height}`}
          preserveAspectRatio='none'
        >
          {groups.map((g, i) => {
            const width = weight(g) * scale;
            const start = y;
            y += width;
            const end = 48 * i + 24 - width / 2;
            return (
              <path
                key={g.name}
                className={
                  g.change > 0 ? 'growth' : g.change < 0 ? 'saving' : ''
                }
                fill='currentColor'
                opacity={selected && selected !== g.name ? 0.15 : 0.72}
                d={`M0 ${start} C48 ${start} 52 ${end} 100 ${end} v${width} C52 ${end + width} 48 ${start + width} 0 ${start + width} Z`}
              />
            );
          })}
        </svg>
        <div>
          {groups.map((g) => {
            const file = row.files.find((f) => f.package === g.name);
            return (
              <button
                type='button'
                className='pkg-row'
                key={g.name}
                aria-pressed={selected === g.name}
                onClick={() => select(selected === g.name ? '' : g.name)}
              >
                <span>
                  {g.name.replace('@generaltranslation/', '')}
                  <small>
                    {file
                      ? `${file.after === 0 ? 'Removed' : file.before === 0 ? 'Added' : 'Changed'} · ${file.path.split('/').pop()}`
                      : formatBytes(g.to)}
                  </small>
                </span>
                <Delta bytes={g.change} />
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

function MapView({ row, query }: { row: Row; query: string }) {
  const [before, setBefore] = useState(false);
  const [zoom, setZoom] = useState('');
  const [width, setWidth] = useState(0);
  const measure = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const observer = new window.ResizeObserver(() =>
      setWidth(element.clientWidth)
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const bundle = before ? row.base : row.head;
  const root = buildTree(bundle.modules, before ? null : row.base.modules);
  return (
    <section>
      <div className='line'>
        <h2>GT treemap</h2>
        <div className='tabs'>
          <button
            aria-pressed={before}
            onClick={() => {
              setBefore(true);
              setZoom('');
            }}
          >
            Before
          </button>
          <button
            aria-pressed={!before}
            onClick={() => {
              setBefore(false);
              setZoom('');
            }}
          >
            After
          </button>
        </div>
      </div>
      <p>
        {zoom ? (
          <button onClick={() => setZoom('')}>All packages / {zoom} ×</button>
        ) : (
          'Select a group to zoom in. Switch to Before to inspect removed files.'
        )}
      </p>
      <div ref={measure}>
        <Treemap
          key={`${before}/${zoom}`}
          root={findNode(root, zoom) ?? root}
          width={width}
          height={370}
          totalBytes={bundle.totalBytes}
          query={query}
          onZoom={setZoom}
        />
      </div>
    </section>
  );
}

function Details({ row }: { row: Row }) {
  const [pkg, setPkg] = useState('');
  const [query, setQuery] = useState('');
  const files = row.files.filter(
    (f) =>
      (!pkg || f.package === pkg) &&
      `${f.package}/${f.path}`
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  );
  const peak = Math.max(1, ...files.map((f) => Math.abs(f.change)));
  return (
    <>
      <section className='breakdown'>
        <h2>
          {labels[row.example]} · {row.kind === 'client' ? 'Browser' : 'Server'}
        </h2>
        <Packages row={row} selected={pkg} select={setPkg} />
      </section>
      <section>
        <div className='line'>
          <h2>Changed files · {files.length}</h2>
          <input
            type='search'
            aria-label='Search files and treemap'
            placeholder='Find a package or file'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {pkg && (
          <button className='clear' onClick={() => setPkg('')}>
            {pkg} ×
          </button>
        )}
        {files.length === 0 ? (
          <p>
            {row.files.length
              ? 'No matches. Clear your filters to see all changes.'
              : 'No GT files changed in this bundle.'}
          </p>
        ) : (
          <div className='files'>
            {files.map((f) => (
              <div className='file-row' key={`${f.package}/${f.path}`}>
                <span>
                  {f.path}
                  <small>
                    {f.package} ·{' '}
                    {f.before === 0
                      ? 'Added'
                      : f.after === 0
                        ? 'Removed'
                        : `${formatBytes(f.before)} → ${formatBytes(f.after)}`}
                  </small>
                </span>
                <div className='meter'>
                  <i
                    className={f.change > 0 ? 'growth' : 'saving'}
                    style={{ width: `${(100 * Math.abs(f.change)) / peak}%` }}
                  />
                </div>
                <Delta bytes={f.change} />
              </div>
            ))}
          </div>
        )}
      </section>
      <MapView row={row} query={query} />
      <section>
        <h2>Whole {row.kind} bundle</h2>
        <p>
          All JS: {formatBytes(row.base.totalBytes)} →{' '}
          {formatBytes(row.head.totalBytes)} · Gzip:{' '}
          {formatBytes(row.base.gzipBytes)} → {formatBytes(row.head.gzipBytes)}{' '}
          · Unmapped: {formatBytes(row.base.unmappedBytes)} →{' '}
          {formatBytes(row.head.unmappedBytes)}
        </p>
      </section>
    </>
  );
}

export function Explorer({ base, head }: Comparison) {
  const [kind, setKind] = useState<'client' | 'server'>('client');
  const [example, setExample] = useState('');
  const rows = compare(base, head).filter((r) => r.kind === kind);
  const row = rows.find((r) => r.example === example) ?? rows[0];
  const max = Math.max(
    1,
    ...rows.flatMap((r) => [gtBytes(r.base), gtBytes(r.head)])
  );
  return (
    <main className='comparison'>
      <div className='line'>
        <h1>GT bundle changes</h1>
        <div className='tabs'>
          <button
            aria-pressed={kind === 'client'}
            onClick={() => setKind('client')}
          >
            Browser
          </button>
          <button
            aria-pressed={kind === 'server'}
            onClick={() => setKind('server')}
          >
            Server
          </button>
        </div>
      </div>
      <p>
        Minified GT JavaScript across all chunks, before compression. Not
        initial download size.
      </p>
      <div className='legend'>
        <span>Before · {base.sha.slice(0, 9)}</span>
        <span>After · {head.sha.slice(0, 9)}</span>
      </div>
      {rows.map((r) => (
        <button
          key={r.example}
          className='compare-row'
          aria-pressed={row === r}
          onClick={() => setExample(r.example)}
        >
          <span>{labels[r.example]}</span>
          <div className='bars'>
            {[r.base, r.head].map((b, i) => (
              <i
                key={i}
                style={{ width: `${(100 * gtBytes(b)) / max}%` }}
                title={formatBytes(gtBytes(b))}
              />
            ))}
          </div>
          <Delta bytes={r.delta} />
        </button>
      ))}
      {row ? (
        <Details key={row.example + kind} row={row} />
      ) : (
        <p>No matching bundles.</p>
      )}
    </main>
  );
}

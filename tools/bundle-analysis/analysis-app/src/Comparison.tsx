import { useCallback, useState, type ReactNode } from 'react';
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

function Maps({ row, pkg, query }: { row: Row; pkg: string; query: string }) {
  const [zoom, setZoom] = useState(pkg);
  const [width, setWidth] = useState(0);
  const measure = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const observer = new window.ResizeObserver(() =>
      setWidth(element.clientWidth)
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <section className='gt-row'>
      <div className='line'>
        <h2>Bundle maps</h2>
        {zoom !== pkg && (
          <button className='reset' onClick={() => setZoom(pkg)}>
            Reset zoom ×
          </button>
        )}
      </div>
      <p>
        {zoom ? <code>{zoom}</code> : 'Select a folder to zoom into both maps.'}{' '}
        Tiles show relative size within each map.
      </p>
      <div className='maps'>
        {[row.base, row.head].map((bundle, i) => {
          const root = findNode(
            buildTree(bundle.modules, i ? row.base.modules : null, zoom),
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
                  key={zoom}
                  root={root}
                  width={width}
                  height={320}
                  totalBytes={bundle.totalBytes}
                  query={query}
                  onZoom={setZoom}
                />
              ) : (
                <p>Not in this build.</p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Details({ row }: { row: Row }) {
  const [pkg, setPkg] = useState('');
  const [query, setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const files = row.files.filter(
    (f) =>
      (!pkg || f.package === pkg) &&
      `${f.package}/${f.path}`.toLowerCase().includes(search)
  );
  const scale = Math.max(
    1,
    ...row.packages.flatMap((p) => [p.before, p.after])
  );
  const before = gtBytes(row.base);
  const after = gtBytes(row.head);
  return (
    <>
      <div className='gt-hatch' />
      <section className='gt-row packages'>
        <div className='line'>
          <h2>
            {labels[row.example]} <span>/ {kinds[row.kind]}</span>
          </h2>
          <div className='impact'>
            <Delta before={before} after={after} />
            {before > 0 && row.delta !== 0 && (
              <span>
                {formatPercent(Math.abs(row.delta), before)}{' '}
                {row.delta < 0 ? 'smaller' : 'larger'}
              </span>
            )}
          </div>
        </div>
        <p>Select a package to filter the files and maps below.</p>
        <Columns>GT package</Columns>
        {row.packages.map(({ name, before, after }) => (
          <button
            className='ledger'
            key={name}
            aria-pressed={pkg === name}
            onClick={() => setPkg(pkg === name ? '' : name)}
          >
            <span className='package-name'>{name}</span>
            <Sizes before={before} after={after} scale={scale} />
          </button>
        ))}
        {!row.packages.length && <p>No GT code in either build.</p>}
      </section>
      <section className='gt-row'>
        <div className='line'>
          <h2>
            Changed files <span>{files.length}</span>
          </h2>
          <label className='search'>
            <SearchIcon />
            <input
              type='search'
              aria-label='Search files and maps'
              placeholder='Search files and maps'
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
        {pkg && (
          <button className='reset' onClick={() => setPkg('')}>
            Clear {pkg} filter ×
          </button>
        )}
        {files.length ? (
          <>
            <Columns>File</Columns>
            <div className='files'>
              {files.map((f) => (
                <div className='ledger' key={`${f.package}/${f.path}`}>
                  <span className='path'>
                    {f.path}
                    <small>
                      {f.package}
                      {!f.before ? ' · Added' : !f.after ? ' · Removed' : ''}
                    </small>
                  </span>
                  <Sizes before={f.before} after={f.after} />
                </div>
              ))}
            </div>
          </>
        ) : (
          <p>
            {!row.files.length
              ? 'No GT files changed in this bundle.'
              : 'No changed files match these filters.'}
          </p>
        )}
      </section>
      <Maps key={pkg} row={row} pkg={pkg} query={query} />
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
  const bundles = compare(base, head);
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

import { createRoot } from 'react-dom/client';
import type { Comparison } from '../shared/comparison.ts';
import { Explorer } from './Comparison.tsx';

const root = createRoot(document.getElementById('root')!);
const route = /^\/pr\/([1-9]\d*)\/([0-9a-f]{40})\/?$/.exec(
  window.location.pathname
);

async function load() {
  const [, pr, sha] = route ?? [];
  if (!pr || !sha) throw new Error('Invalid report link');
  const response = await fetch(
    `${import.meta.env.BUNDLE_DATA_ORIGIN}/pr/${pr}/${sha}.json`
  );
  if (!response.ok) throw new Error('Report unavailable');
  const data: Comparison = await response.json();
  if (data.head.sha !== sha) throw new Error('Mismatched report');
  root.render(<Explorer {...data} pr={pr} />);
}

load().catch(() => {
  root.render(
    <main className='gt-frame'>
      <div className='gt-row'>
        <h1>Bundle comparison unavailable</h1>
        <p>
          {route ? (
            <>
              This report may have expired. Check the size-limit comment on{' '}
              <a
                href={`https://github.com/generaltranslation/gt/pull/${route[1]}`}
              >
                PR #{route[1]}
              </a>{' '}
              for a newer report.
            </>
          ) : (
            'Open the bundle breakdown link in a pull request’s size-limit comment.'
          )}
        </p>
      </div>
    </main>
  );
});

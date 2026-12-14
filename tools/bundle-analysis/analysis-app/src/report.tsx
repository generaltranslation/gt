import { createRoot } from 'react-dom/client';
import type { Comparison } from '../shared/comparison.ts';
import { Explorer } from './Comparison.tsx';

async function load(): Promise<Comparison> {
  const inline = document.getElementById('report');
  if (inline) return JSON.parse(inline.textContent ?? '');
  const match = /^\/pr\/([1-9]\d*)(?:\/([0-9a-f]{40}))?\/?$/.exec(
    window.location.pathname
  );
  if (!match) throw new Error('Open the bundle link on a pull request.');
  const origin = document.documentElement.dataset.origin;
  const response = await fetch(
    `${origin}/pr/${match[1]}/${match[2] ?? 'latest'}.json`
  );
  if (!response.ok)
    throw new Error('This comparison is unavailable or has expired.');
  return response.json();
}

const root = createRoot(document.getElementById('root')!);
load()
  .then((data) => root.render(<Explorer {...data} />))
  .catch(() =>
    root.render(
      <p role='alert'>
        No report found. Open the latest bundle link on the pull request.
      </p>
    )
  );

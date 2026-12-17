'use client';

import { lazy, Suspense, useState } from 'react';
import { useGT } from 'gt-next';

const Preview = lazy(() =>
  import('./Preview').then(({ Preview }) => ({ default: Preview }))
);

export function Preferences() {
  const t = useGT();
  const [large, setLarge] = useState(false);
  const [open, setOpen] = useState(false);

  return (
    <main aria-labelledby='preferences'>
      <label>
        <input
          type='checkbox'
          checked={large}
          onChange={(event) => setLarge(event.target.checked)}
        />
        {t`Large text`}
      </label>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t`Hide preview` : t`Show preview`}
      </button>
      {open && (
        <Suspense fallback={<p>{t`Loading preview…`}</p>}>
          <Preview large={large} />
        </Suspense>
      )}
    </main>
  );
}

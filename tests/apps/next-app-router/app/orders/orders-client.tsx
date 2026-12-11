'use client';

import { useState } from 'react';
import { LocaleSelector, T, msg, useGT } from 'gt-next';

const labels = {
  packed: (t: ReturnType<typeof useGT>) => t`Packed today`,
};

export function OrdersClient() {
  const t = useGT();
  const [draft, setDraft] = useState('');

  return (
    <section className='panel'>
      <p className='label'>Client component of the orders page</p>
      <LocaleSelector />
      <T>
        <p>This paragraph is translated in a client component of one page.</p>
      </T>
      <p>{t`A string from useGT in a client component of one page.`}</p>
      <p id='packed'>{labels.packed(t)}</p>
      <input
        id='draft'
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <button
        type='button'
        onClick={() => {
          // Next removes this branch from the server build, so only a browser chunk holds the msg().
          if (typeof window !== 'undefined') {
            document.cookie = `notice=${encodeURIComponent(msg('A client-translated string from useGT.'))}`;
          }
        }}
      >
        {t({ context: 'button' })`Save`}
      </button>
    </section>
  );
}

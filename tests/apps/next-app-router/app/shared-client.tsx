'use client';

import { T, useGT } from 'gt-next';

export function SharedClient() {
  const t = useGT();

  return (
    <section className='panel'>
      <p className='label'>Client component on every page</p>
      <T>
        <p>
          This paragraph is translated in a client component both pages use.
        </p>
      </T>
      <p>{t`A string from useGT in a client component both pages use.`}</p>
    </section>
  );
}

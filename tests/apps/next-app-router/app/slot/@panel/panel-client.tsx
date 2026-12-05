'use client';

import { T } from 'gt-next';

export function PanelClient() {
  return (
    <section className='panel'>
      <p className='label'>Client component of a parallel route</p>
      <T>
        <p>
          This paragraph is translated in a parallel route beside a static page.
        </p>
      </T>
    </section>
  );
}

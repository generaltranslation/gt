'use client';

import { T } from 'gt-next';

export function OrdersNav() {
  return (
    <section className='panel'>
      <p className='label'>Client component of the orders layout</p>
      <T>
        <p>This paragraph is translated in a client component of a layout.</p>
      </T>
    </section>
  );
}

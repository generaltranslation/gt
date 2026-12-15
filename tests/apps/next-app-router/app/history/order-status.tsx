'use client';

import { msg, useGT, useMessages } from 'gt-next';
import { useState } from 'react';

const details = msg('Order details');

export function OrderStatus() {
  const t = useGT();
  const m = useMessages();
  const [delivered, setDelivered] = useState(false);
  return (
    <>
      <p>{m(details)}</p>
      <button type='button' onClick={() => setDelivered(!delivered)}>
        {delivered ? t`Orders delivered` : t`Shipped orders`}
      </button>
    </>
  );
}

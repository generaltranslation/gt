'use client';

import { useGT } from 'gt-next';
import { useState } from 'react';

export function OrderStatus() {
  const t = useGT();
  const [delivered, setDelivered] = useState(false);
  return (
    <button type='button' onClick={() => setDelivered(!delivered)}>
      {delivered ? t`Orders delivered` : t`Shipped orders`}
    </button>
  );
}

'use client';

import type { useGT } from 'gt-next';

export function Shipped({ t }: { t: ReturnType<typeof useGT> }) {
  return <p id='shipped'>{t`Shipped orders`}</p>;
}

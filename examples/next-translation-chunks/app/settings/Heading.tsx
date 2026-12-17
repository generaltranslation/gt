'use client';

import { useGT } from 'gt-next';

export function Heading() {
  const t = useGT();
  return <h1 id='preferences'>{t`Reading preferences`}</h1>;
}

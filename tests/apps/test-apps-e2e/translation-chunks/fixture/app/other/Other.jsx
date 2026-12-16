'use client';
import { useGT } from 'gt-next';
import { common } from '../common';
import { extra } from '../extra';
export function Other() {
  const t = useGT();
  return (
    <aside>
      {t`Carnation`} {common(t)} {extra(t)}
    </aside>
  );
}

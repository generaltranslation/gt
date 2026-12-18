'use client';

import { T, msg, useGT, useMessages, derive } from 'gt-next';
import { label } from '../../shared/labels';
const note = msg('Read later');
export function Card({ compact = false }) {
  const t = useGT();
  const m = useMessages();
  return (
    <section>
      🌍<T>Welcome</T>
      <p>{t`View ${derive(compact ? 'list' : 'grid')}`}</p>
      {label(t)}
      {m(note)}
    </section>
  );
}

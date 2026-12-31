'use client';
import { useGT } from 'gt-next';
import { use, useState } from 'react';
import { common } from '../common';
import { extra } from '../extra';
export function Other() {
  const t = useGT();
  const [request, setRequest] = useState(null);
  if (request && !use(request).ok) throw new Error('Expected request failure');
  return (
    <>
      <aside>
        {t`Carnation`} {common(t)} {extra(t)}
      </aside>
      <button onClick={() => setRequest(fetch('/fail'))}>fail</button>
    </>
  );
}

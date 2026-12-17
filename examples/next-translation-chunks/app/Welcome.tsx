'use client';

import { useGT } from 'gt-next';
import Link from 'next/link';

export function Welcome() {
  const t = useGT();
  return (
    <main>
      <h1>{t`Make reading your own`}</h1>
      <p>{t`Choose a text size and preview a passage from the journal.`}</p>
      <Link href='/settings' prefetch={false}>{t`Open settings`}</Link>
    </main>
  );
}

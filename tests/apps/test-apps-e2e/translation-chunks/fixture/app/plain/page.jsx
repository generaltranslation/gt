'use client';
import Link from 'next/link';
import { useGT } from 'gt-next';

export default function Page() {
  const t = useGT();
  return (
    <>
      <article>{t`Iris`}</article>
      <Link href='/other/missing' prefetch={false}>
        missing
      </Link>
    </>
  );
}

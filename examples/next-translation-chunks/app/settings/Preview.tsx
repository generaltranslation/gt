'use client';

import { useGT } from 'gt-next';

export default function Preview({ large }: { large: boolean }) {
  const t = useGT();
  return (
    <blockquote className={large ? 'large' : undefined}>
      {t`At sunrise, the hills turned the color of honey.`}
    </blockquote>
  );
}

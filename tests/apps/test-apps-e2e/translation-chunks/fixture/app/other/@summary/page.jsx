'use client';
import { useGT } from 'gt-next';

export default function Summary() {
  const t = useGT();
  return <footer>{t`Carnation`}</footer>;
}

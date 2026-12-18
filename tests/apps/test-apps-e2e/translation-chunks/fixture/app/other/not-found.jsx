'use client';
import { useGT } from 'gt-next';

export default function NotFound() {
  const t = useGT();
  return <h2>{t`Not found`}</h2>;
}

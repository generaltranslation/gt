'use client';
import { useGT } from 'gt-next';

export default function Loading() {
  const t = useGT();
  return <b>{t`Loading`}</b>;
}

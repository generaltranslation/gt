'use client';
import { useGT } from 'gt-next';

export default function ErrorBoundary({ reset }) {
  const t = useGT();
  return <button onClick={reset}>{t`Retry`}</button>;
}

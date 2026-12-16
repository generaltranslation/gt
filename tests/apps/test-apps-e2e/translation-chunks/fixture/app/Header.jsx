'use client';
import { useGT } from 'gt-next';
export function Header() {
  const t = useGT();
  return <header>{t`Sunflower`}</header>;
}

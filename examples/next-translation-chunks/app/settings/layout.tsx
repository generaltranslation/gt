import type { ReactNode } from 'react';
import { Heading } from './Heading';

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Heading />
      {children}
    </>
  );
}

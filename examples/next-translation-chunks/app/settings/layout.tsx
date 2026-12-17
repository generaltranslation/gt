import type { ReactNode } from 'react';
import { GTSegment } from 'gt-next/experimental/chunks';
import { Heading } from './Heading';

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <GTSegment id='app/settings/layout'>
      <Heading />
      {children}
    </GTSegment>
  );
}

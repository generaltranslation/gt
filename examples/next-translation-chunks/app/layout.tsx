import type { ReactNode } from 'react';
import { GTProvider } from 'gt-next';
import { GTSegment } from 'gt-next/experimental/chunks';
import { getLocale } from 'gt-next/server';
import { Navigation } from './Navigation';
import './globals.css';

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html lang={await getLocale()}>
      <body>
        <GTProvider disableProviderStreaming>
          <GTSegment id='HOISTED'>
            <Navigation />
            {children}
          </GTSegment>
        </GTProvider>
      </body>
    </html>
  );
}

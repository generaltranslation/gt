import type { Metadata } from 'next';
import { GTProvider, GTSegment } from 'gt-next';
import { getLocale } from 'gt-next/server';
import { Suspense } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'gt-next App Router Test',
  description: 'Boilerplate app for testing gt-next (RSC + SSR)',
  icons: { icon: 'data:,' },
};

type Props = Readonly<{ children: React.ReactNode }>;
const segments = process.env.CHECK_SEGMENTS === '1';

export default function RootLayout({ children }: Props) {
  const document = <DocumentShell>{children}</DocumentShell>;
  return segments ? <Suspense fallback={null}>{document}</Suspense> : document;
}

async function DocumentShell({ children }: Props) {
  return (
    <html lang={await getLocale()}>
      <body>
        <GTProvider disableProviderStreaming={segments}>
          {segments ? (
            <GTSegment experimentalScope='root'>{children}</GTSegment>
          ) : (
            children
          )}
        </GTProvider>
      </body>
    </html>
  );
}

import { GTProvider, GTSegment } from 'gt-next';
import { getLocale } from 'gt-next/server';
import { Suspense } from 'react';

type Props = Readonly<{ children: React.ReactNode }>;

export default function RootLayout({ children }: Props) {
  return (
    <Suspense fallback={null}>
      <DocumentShell>{children}</DocumentShell>
    </Suspense>
  );
}

async function DocumentShell({ children }: Props) {
  return (
    <html lang={await getLocale()}>
      <body>
        <GTProvider disableProviderStreaming>
          <div>
            <GTSegment experimentalScope='root'>{children}</GTSegment>
          </div>
        </GTProvider>
      </body>
    </html>
  );
}

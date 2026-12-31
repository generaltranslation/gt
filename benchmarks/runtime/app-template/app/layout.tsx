import type { ReactNode } from 'react';
import { GTProvider } from 'gt-next';
import { getLocale } from 'gt-next/server';

export const dynamic = 'force-dynamic';

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html lang={await getLocale()}>
      <body>
        <GTProvider>{children}</GTProvider>
      </body>
    </html>
  );
}

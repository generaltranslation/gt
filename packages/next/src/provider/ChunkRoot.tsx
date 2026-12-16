'use client';

import { getReactI18nCache } from '@generaltranslation/react-core/pure';
import { GTSegment } from 'gt-react';
import type { ReactNode } from 'react';
import { initializeGT } from '../setup/initGT';
import { use } from '../utils/use';
import { registerImports } from './imports';

export function ChunkRoot({
  locale,
  imports,
  children,
}: {
  locale: string;
  imports: Record<string, string>;
  children?: ReactNode;
}) {
  if (typeof window !== 'undefined') {
    registerImports({ locale, imports });
    return children;
  }
  if (!Object.keys(imports).length) return children;
  initializeGT();
  // Keep the returned table in this render even when the cache TTL is zero.
  const translations = use(getReactI18nCache().loadTranslations(locale));
  return (
    <GTSegment locale={locale} translations={translations}>
      {children}
    </GTSegment>
  );
}

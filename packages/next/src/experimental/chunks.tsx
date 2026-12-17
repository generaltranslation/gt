import 'server-only';
import { cache, type ReactNode } from 'react';
import { getI18nConfig } from 'gt-i18n/internal';
import { getReactI18nCache } from '@generaltranslation/react-core/pure';
import { createGtNextDiagnostic } from '../errors/diagnostics';
import { getLocale } from '../request/getLocale';
import { readChunkTables } from '../provider/chunkTables';
import { ChunkRoot } from '../provider/ChunkRoot';
import { Client_GTSegment } from '../utils/client-boundary';

const readTables = cache((locale: string) => {
  // Turbopack runs this module in server/chunks/ssr, and the index exists only after compilation.
  const index = require.resolve(
    /* turbopackIgnore: true */ '../../gt-chunks.json'
  );
  return readChunkTables(index, locale);
});

export async function GTSegment({
  id,
  children,
}: {
  id: string;
  children?: ReactNode;
}) {
  const locale = await getLocale();
  const required = getI18nConfig().requiresTranslation({ locale });
  if (process.env.NODE_ENV !== 'production') {
    if (id !== 'HOISTED' || !required) return children;
    return (
      <Client_GTSegment
        locale={locale}
        translations={await getReactI18nCache().loadTranslations(locale)}
      >
        {children}
      </Client_GTSegment>
    );
  }
  const data = required ? await readTables(locale) : undefined;
  const translations = data?.tables[id];
  if (required && !translations)
    throw new Error(
      createGtNextDiagnostic({
        severity: 'Error',
        whatHappened: 'Missing translation segment',
        details: [locale, id],
      })
    );
  const segment = (
    <Client_GTSegment locale={locale} translations={translations ?? {}}>
      {children}
    </Client_GTSegment>
  );
  return id === 'HOISTED' ? (
    <ChunkRoot locale={locale} imports={data?.imports ?? {}}>
      {segment}
    </ChunkRoot>
  ) : (
    segment
  );
}

import 'server-only';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { cache, type ReactNode } from 'react';
import { getI18nConfig } from 'gt-i18n/internal';
import {
  getReactI18nCache,
  type TranslationsSnapshot,
} from '@generaltranslation/react-core/pure';
import { createGtNextDiagnostic } from '../errors/diagnostics';
import { getLocale } from '../request/getLocale';
import { ChunkRoot } from '../provider/ChunkRoot';
import { Client_GTSegment } from '../utils/client-boundary';

type Tables = { tables: TranslationsSnapshot; imports: Record<string, string> };

const readTables = cache((locale: string): Tables | undefined => {
  // Turbopack runs this module in server/chunks/ssr, and the index exists only after compilation.
  const index = require.resolve(
    /* turbopackIgnore: true */ '../../gt-chunks.json'
  );
  const locales: Record<string, string> = JSON.parse(
    readFileSync(index, 'utf8')
  );
  if (!Object.hasOwn(locales, locale)) return;
  const file = join(dirname(index), 'gt-chunks', locales[locale] + '.json');
  return JSON.parse(readFileSync(file, 'utf8'));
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
  const data = required ? readTables(locale) : undefined;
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

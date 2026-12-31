import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeSvelteSource } from '@generaltranslation/svelte-extractor';
import { parse } from 'svelte/compiler';
import type { Content } from '@generaltranslation/format';
import { vi } from 'vitest';
import { initializeGT, type GTSvelteConfig } from '../src/runtime/config';

/** Hash of the `<T>` at `index` in a fixture, in source order. */
export function hashOf(fixture: string, index = 0): string {
  // Vitest runs from the package root; jsdom has no file-based import.meta.url.
  const path = join(process.cwd(), '__tests__/fixtures', fixture);
  const { translations, errors } = analyzeSvelteSource(
    readFileSync(path, 'utf8'),
    { parse }
  );
  if (errors.length > 0) throw new Error(JSON.stringify(errors));
  const translation = translations[index];
  if (!translation) throw new Error(`${fixture} has no <T> at ${index}`);
  return translation.hash;
}

/** Source and hash of every string call in a fixture, in source order. */
export function stringsOf(fixture: string) {
  const path = join(process.cwd(), '__tests__/fixtures', fixture);
  const { strings, errors } = analyzeSvelteSource(readFileSync(path, 'utf8'), {
    parse,
  });
  if (errors.length > 0) throw new Error(JSON.stringify(errors));
  return strings.map(({ source, hash }) => ({ source, hash }));
}

/** Initializes GT with an in-memory translation catalog. */
export function setupGT(
  catalog: Record<string, Record<string, Content>> = {},
  loadTranslations: (
    locale: string
  ) => Promise<Record<string, Content>> = async (locale) =>
    catalog[locale] ?? {}
) {
  initializeGT({
    defaultLocale: 'en',
    locales: ['en', 'fr', 'de', 'ar', 'he', 'fa'],
    loadTranslations,
  });
}

export const hello: Content = ['Hello, ', ['name'], '!'];

export function translateMessage(source: Content): Content {
  return typeof source === 'string'
    ? '[fr] ' + source
    : ['[fr] Hello, ', ['name'], '!'];
}

/** A runtime translation request entry, as gt-i18n sends it. */
export type RuntimeTranslationRequest = {
  source: Content;
  metadata: { hash: string; context?: string; dataFormat: string };
};

/**
 * Initializes GT with credentials and answers runtime translation requests
 * with `translate`. Returns the requested entries.
 */
export function setupRuntimeTranslation(
  translate: (source: Content) => Content,
  config: Partial<GTSvelteConfig> = {}
): RuntimeTranslationRequest[] {
  const requests: RuntimeTranslationRequest[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo, init?: RequestInit) => {
    const body = (await new Request(input, init).json()) as {
      targetLocale: string;
      requests: RuntimeTranslationRequest[];
    };
    requests.push(...body.requests);
    return Response.json({
      results: body.requests.map((request) => ({
        status: 'succeeded',
        translation: translate(request.source),
        dataFormat: request.metadata.dataFormat,
        locale: body.targetLocale,
      })),
    });
  });
  initializeGT({
    defaultLocale: 'en',
    locales: ['en', 'fr'],
    projectId: 'project-id',
    apiKey: 'api-key',
    loadTranslations: async () => ({}),
    ...config,
  });
  return requests;
}

/** Removes Svelte's hydration comments from rendered HTML. */
export function withoutComments(html: string): string {
  // Repeat until nothing changes so a removal cannot leave a comment behind.
  let previous: string;
  do {
    previous = html;
    html = html.replace(/<!--[^>]*-->/g, '');
  } while (html !== previous);
  return html;
}

import { getReactI18nCache } from '@generaltranslation/react-core/pure';
import { getI18nConfig } from 'gt-i18n/internal';
import type { SharedGTProviderProps } from 'gt-react';
import { usePathname, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { translationsNotInHtmlWarning } from '../errors/client';
import { use } from './use';

type Translations = SharedGTProviderProps['translations'];
type LocaleTranslations = Translations[string];

/**
 * A provider's translations, and on the server the data block text that
 * carries them: a browser keeps the text the server wrote.
 */
export type TranslationsInHtml = { translations: Translations; json?: string };

const translationsAttribute = 'data-gt-translations';
const noTranslations: LocaleTranslations = {};
const readTranslations = new Map<string, TranslationsInHtml>();
const unresolved = new Promise<never>(() => undefined);
const reloadKey = '__generaltranslationReloadedFor';
let requestedDocument: string | undefined;
let documentState: { rendered: boolean; reloadedFor: unknown } | undefined;
let warnedNotInHtml = false;

/**
 * The provider's translations: on the server, loaded and serialized for the
 * data block; in a browser, read from the data block the server rendered.
 * `undefined` in a browser whose document does not have the locale's
 * translations: render {@link LoadDocument} instead.
 */
export function useTranslationsInHtml(
  locale: string
): TranslationsInHtml | undefined {
  if (typeof window !== 'undefined') return readFromDocument(locale);
  const localeTranslations = loadOnServer(locale);
  return {
    translations: { [locale]: localeTranslations },
    json: serializeForHtml(localeTranslations),
  };
}

/** The data block that a browser reads the provider's translations from. */
export function TranslationsScript({
  locale,
  json,
}: {
  locale: string;
  json: string | undefined;
}) {
  // React 18 escapes a script's text child, so the server writes HTML; hydration keeps it and a browser render writes none.
  return (
    <script
      type='application/json'
      {...{ [translationsAttribute]: locale }}
      dangerouslySetInnerHTML={{ __html: json ?? '' }}
      suppressHydrationWarning
    />
  );
}

/** Whether a browser can render the locale without loading a new document. */
export function hasTranslationsInHtml(locale: string): boolean {
  return (
    readTranslations.has(locale) ||
    !getI18nConfig().requiresTranslation({ locale }) ||
    findInDocument(locale) !== undefined
  );
}

/**
 * Loads the URL being rendered as a new document, whose server render writes
 * the locale's translations, and keeps the previous page on screen until then.
 * When this document is that URL's and still lacks them, it renders source text.
 */
export function LoadDocument({
  locale,
  children,
}: {
  locale: string;
  children: (inHtml: TranslationsInHtml) => ReactNode;
}): ReactNode {
  const pathname = usePathname();
  const search = useSearchParams()?.toString();
  const href = `${process.env._GENERALTRANSLATION_BASE_PATH ?? ''}${pathname}${search ? `?${search}` : ''}`;
  const target = normalizeHref(href);
  if (
    target === documentHref() &&
    (documentState?.rendered === false || documentState?.reloadedFor === target)
  ) {
    return children(sourceText(locale));
  }
  if (requestedDocument !== href) {
    requestedDocument = href;
    // A page restored from the back/forward cache keeps this module's state.
    globalThis.addEventListener('pageshow', forgetRestoredRequest);
    // A canceled navigation leaves this page in place, and the visitor's next input may try again.
    for (const type of ['pointerdown', 'keydown']) {
      globalThis.addEventListener(type, forgetRequest, {
        capture: true,
        once: true,
      });
    }
    if (target === currentHref()) {
      // Read by the reloaded document's first render, before Next.js replaces the history state.
      history.replaceState({ ...history.state, [reloadKey]: target }, '');
      globalThis.location.reload();
    } else {
      globalThis.location.assign(href);
    }
  }
  return use(unresolved);
}

/**
 * JSON that an HTML parser cannot end early and that is also valid JavaScript.
 */
export function serializeForHtml(value: unknown): string {
  return JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}

function forgetRestoredRequest(event: PageTransitionEvent) {
  if (event.persisted) forgetRequest();
}

function forgetRequest() {
  requestedDocument = undefined;
}

function loadOnServer(locale: string): LocaleTranslations {
  if (!getI18nConfig().requiresTranslation({ locale })) return noTranslations;
  const i18nCache = getReactI18nCache();
  // React reuses the first render's promise when it renders again after it resolves.
  return (
    i18nCache.getLoadedTranslations(locale) ??
    use(i18nCache.loadTranslations(locale))
  );
}

function readFromDocument(locale: string): TranslationsInHtml | undefined {
  const cached = readTranslations.get(locale);
  if (cached) return cached;
  documentState ??= readDocumentState();
  if (!getI18nConfig().requiresTranslation({ locale })) {
    return remember(locale, noTranslations);
  }
  const json = findInDocument(locale);
  return json === undefined
    ? undefined
    : remember(locale, JSON.parse(json) as LocaleTranslations);
}

function readDocumentState(): NonNullable<typeof documentState> {
  const { [reloadKey]: reloadedFor, ...state } = (history.state ??
    {}) as Record<string, unknown>;
  // The marker belongs to this document only; Next.js would keep it in the history entry.
  if (reloadedFor !== undefined) history.replaceState(state, '');
  return {
    // A provider that was server rendered wrote a data block, even for a locale without translations.
    rendered:
      document.querySelector(`script[${translationsAttribute}]`) !== null,
    reloadedFor,
  };
}

function sourceText(locale: string): TranslationsInHtml {
  if (!warnedNotInHtml) {
    warnedNotInHtml = true;
    console.warn(translationsNotInHtmlWarning);
  }
  return remember(locale, noTranslations);
}

function remember(
  locale: string,
  localeTranslations: LocaleTranslations
): TranslationsInHtml {
  const result = { translations: { [locale]: localeTranslations } };
  readTranslations.set(locale, result);
  return result;
}

/** This document's URL, which a soft navigation does not change. */
function documentHref(): string {
  const entry = performance.getEntriesByType?.('navigation')[0];
  const { pathname, search } = new URL(entry?.name ?? globalThis.location.href);
  return normalizeHref(`${pathname}${search}`);
}

function findInDocument(locale: string): string | undefined {
  const element = Array.from(
    document.querySelectorAll(`script[${translationsAttribute}]`)
  ).find(
    (candidate) => candidate.getAttribute(translationsAttribute) === locale
  );
  // A data block a browser render added has no text: it belongs to a locale already read.
  return element?.textContent || undefined;
}

function currentHref(): string {
  const { pathname, search } = globalThis.location;
  return normalizeHref(`${pathname}${search}`);
}

/** The same URL however its query is encoded or whether it ends in a slash. */
function normalizeHref(href: string): string {
  const queryStart = href.indexOf('?');
  const pathname = queryStart < 0 ? href : href.slice(0, queryStart);
  const query =
    queryStart < 0
      ? ''
      : new URLSearchParams(href.slice(queryStart + 1)).toString();
  return `${pathname.replace(/(.)\/$/, '$1')}${query ? `?${query}` : ''}`;
}

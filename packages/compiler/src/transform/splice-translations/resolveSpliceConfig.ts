import { defaultDefaultLocale } from '@generaltranslation/format/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { defaultLocaleCookieName } from 'gt-i18n/internal/cookies';
import type {
  GTConfig,
  GTSpliceDeliveryOptions,
} from '../../config/pluginConfig';

const SUPPORTED_FRAMEWORKS = new Set(['vite']);

// What gt-edge accepts as a locale in a URL and a manifest
const LOCALE_TOKEN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/;

const DEFAULT_CHUNK_PREFIX = '/_gt';
const DEFAULT_HEADERS_PREFIX = '/_gt-headers';
const DEFAULT_LOCALE_HEADER = 'x-gt-locale';
const HEADER_DECLARATION = 'const __gt=';

export type SpliceSlotKind = 'jsx' | 'tree';

/** A message a call site reads from a slot of its chunk's header. */
export type SpliceSlotRecord = {
  hash: string;
  kind: SpliceSlotKind;
  /** What the default locale's header holds: the message tree, or null for JSX, which renders its children. */
  defaultValue: unknown;
};

/** What a build that splices translations shares between its hooks. */
export type SpliceTranslationsState = {
  defaultLocale: string;
  /** Every configured locale but the default one */
  targetLocales: string[];
  /** `files.gt.output`, with `[locale]` in it */
  output: string;
  emit: 'runtime' | 'static';
  hashStrategy: 'chunk' | 'locale';
  chunkPrefix: string;
  headersPrefix: string;
  routing: 'cookie' | 'path' | 'header' | 'custom';
  documents: 'spa' | false;
  cookieName: string;
  localeHeader: string;
  headerDeclaration: string;
  /** Every slot a call site reads, by hash, across the build's modules */
  slots: Map<string, SpliceSlotRecord>;
  /** The sorted slot hashes of each rendered chunk, by file name */
  chunkSlots: Map<string, string[]>;
};

const createSpliceConfigError = (why: string, fix: string) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Error',
    whatHappened: "delivery: 'splice' cannot splice translations into chunks",
    why,
    fix,
  });

/**
 * What a build that splices translations into chunk headers works with, or
 * the error that says why it cannot.
 */
export function resolveSpliceConfig(
  gtConfig: GTConfig | undefined,
  options: GTSpliceDeliveryOptions,
  {
    framework,
    compileTimeHash,
  }: { framework: string; compileTimeHash: boolean }
): SpliceTranslationsState | { error: string } {
  if (!SUPPORTED_FRAMEWORKS.has(framework)) {
    return {
      error: createSpliceConfigError(
        `it rewrites the chunks a bundler wrote, which it does not do with ${framework}`,
        'Build with Vite, or use another delivery mode'
      ),
    };
  }
  if (!compileTimeHash) {
    return {
      error: createSpliceConfigError(
        'compileTimeHash is false, and each slot is the hash computed at build time',
        'Remove compileTimeHash: false'
      ),
    };
  }
  if (options.liveSwitch) {
    return {
      error: createSpliceConfigError(
        'live locale switching is not supported yet',
        'Remove liveSwitch; a locale change reloads the page'
      ),
    };
  }
  const output = gtConfig?.files?.gt?.output;
  if (!output?.includes('[locale]')) {
    return {
      error: createSpliceConfigError(
        'files.gt.output does not say where the translations of each locale are',
        'Set files.gt.output in gt.config.json to the path of your translation files, with [locale] in it'
      ),
    };
  }
  const defaultLocale = gtConfig?.defaultLocale ?? defaultDefaultLocale;
  const targetLocales = [...new Set(gtConfig?.locales)].filter(
    (locale) => locale !== defaultLocale
  );
  const invalid = [defaultLocale, ...targetLocales].find(
    (locale) => !LOCALE_TOKEN.test(locale)
  );
  if (invalid !== undefined) {
    return {
      error: createSpliceConfigError(
        `the locale "${invalid}" cannot be part of a URL`,
        'Use locales made of a 2 or 3 letter language and letter or digit subtags'
      ),
    };
  }
  if (!targetLocales.length) {
    return {
      error: createSpliceConfigError(
        'gt.config.json lists no locale other than the default one',
        'Add the locales to translate into under locales'
      ),
    };
  }
  return {
    defaultLocale,
    targetLocales,
    output,
    emit: options.emit ?? 'runtime',
    hashStrategy: options.hashStrategy ?? 'chunk',
    chunkPrefix: options.chunkPrefix ?? DEFAULT_CHUNK_PREFIX,
    headersPrefix: options.headersPrefix ?? DEFAULT_HEADERS_PREFIX,
    routing: options.routing ?? 'cookie',
    documents: options.documents ?? 'spa',
    cookieName: options.cookieName ?? defaultLocaleCookieName,
    localeHeader: options.localeHeader ?? DEFAULT_LOCALE_HEADER,
    headerDeclaration: HEADER_DECLARATION,
    slots: new Map(),
    chunkSlots: new Map(),
  };
}

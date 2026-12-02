import { defaultDefaultLocale } from '@generaltranslation/format/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  defaultEnableI18nCookieName,
  defaultLocaleCookieName,
} from 'gt-i18n/internal/cookies';
import type {
  GTConfig,
  GTSpliceDeliveryOptions,
} from '../../config/pluginConfig';

const SUPPORTED_FRAMEWORKS = new Set(['vite']);

export type SpliceSlotKind = 'jsx' | 'tree';

/** A message a call site reads from a slot of its chunk's header. */
export type SpliceSlotRecord = {
  hash: string;
  kind: SpliceSlotKind;
  /** What the default locale's header holds: the message tree, or null for JSX, which renders its children. */
  defaultValue: unknown;
};

/** Where gt-edge serves a build's chunks and headers from, and how it reads them. */
export type SpliceEdgeSettings = {
  chunkPrefix: string;
  headersPrefix: string;
  localeHeader: string;
  headerDeclaration: string;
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
  routing: 'cookie' | 'path' | 'header' | 'custom';
  documents: 'spa' | false;
  cookieName: string;
  enableI18nCookieName: string;
  /** The edge settings the build was given, which hydrateSpliceDefaults completes */
  edgeOptions: Partial<
    Pick<SpliceEdgeSettings, 'chunkPrefix' | 'headersPrefix' | 'localeHeader'>
  >;
  /** The edge settings, with gt-edge's defaults, once the build has started */
  edge?: SpliceEdgeSettings;
  /** Each call site that reads its translation by hash, as `file (reason)` */
  unspliced: Set<string>;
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
    routing: options.routing ?? 'cookie',
    documents: options.documents ?? 'spa',
    cookieName: options.cookieName ?? defaultLocaleCookieName,
    enableI18nCookieName:
      options.enableI18nCookieName ?? defaultEnableI18nCookieName,
    edgeOptions: {
      chunkPrefix: options.chunkPrefix,
      headersPrefix: options.headersPrefix,
      localeHeader: options.localeHeader,
    },
    unspliced: new Set(),
    slots: new Map(),
    chunkSlots: new Map(),
  };
}

/**
 * Completes the edge settings with gt-edge's defaults, and checks that each
 * locale is one gt-edge serves. Throws the error that says why it is not.
 */
export async function hydrateSpliceDefaults(
  state: SpliceTranslationsState
): Promise<SpliceEdgeSettings> {
  if (state.edge) return state.edge;
  const edge = await import('gt-edge');
  const invalid = [state.defaultLocale, ...state.targetLocales].find(
    (locale) => !edge.LOCALE_TOKEN_PATTERN.test(locale)
  );
  if (invalid !== undefined) {
    throw new Error(
      createSpliceConfigError(
        `the locale "${invalid}" cannot be part of a URL`,
        'Use locales made of a 2 or 3 letter language and letter or digit subtags'
      )
    );
  }
  const { edgeOptions } = state;
  state.edge = {
    chunkPrefix: edgeOptions.chunkPrefix ?? edge.DEFAULT_CHUNK_PREFIX,
    headersPrefix: edgeOptions.headersPrefix ?? edge.DEFAULT_HEADERS_PREFIX,
    localeHeader: edgeOptions.localeHeader ?? edge.DEFAULT_LOCALE_HEADER,
    headerDeclaration: edge.DEFAULT_HEADER_DECLARATION,
  };
  return state.edge;
}

/** The edge settings of a build that has started (see hydrateSpliceDefaults). */
export function getSpliceEdgeSettings(
  state: SpliceTranslationsState
): SpliceEdgeSettings {
  if (!state.edge) {
    throw new Error(
      'The edge settings of a build that splices translations are read before the build started'
    );
  }
  return state.edge;
}

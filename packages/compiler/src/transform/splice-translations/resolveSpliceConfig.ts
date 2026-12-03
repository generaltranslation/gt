import { defaultDefaultLocale } from '@generaltranslation/format/internal';
import type { GTSpliceDeliveryOptions } from 'generaltranslation';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  defaultEnableI18nCookieName,
  defaultLocaleCookieName,
} from 'gt-i18n/internal/cookies';
import type { GTConfig } from '../../config/pluginConfig';

export type SpliceSlotKind = 'jsx' | 'tree';
export type SpliceSlotRecord = {
  hash: string;
  kind: SpliceSlotKind;
  defaultValue: unknown;
};
export type SpliceEdgeSettings = {
  chunkPrefix: string;
  headersPrefix: string;
  headerDeclaration: string;
  callee: string;
  switchPath: string;
  maxBatch: number;
};
export type SpliceTranslationsState = {
  defaultLocale: string;
  targetLocales: string[];
  output: string;
  cookieName: string;
  enableI18nCookieName: string;
  cspNonce?: string;
  edgeOptions: { chunkPrefix?: string; headersPrefix?: string };
  edge?: SpliceEdgeSettings;
  unspliced: Set<string>;
  slots: Map<string, SpliceSlotRecord>;
  chunkSlots: Map<string, string[]>;
};

const configError = (why: string, fix: string) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Error',
    whatHappened: "delivery: 'splice' cannot splice translations into chunks",
    why,
    fix,
  });

export function resolveSpliceConfig(
  gtConfig: GTConfig | undefined,
  options: GTSpliceDeliveryOptions,
  {
    framework,
    compileTimeHash,
  }: { framework: string; compileTimeHash: boolean }
): SpliceTranslationsState | { error: string } {
  if (framework !== 'vite') {
    return {
      error: configError(
        `it rewrites the chunks a bundler wrote, which it does not do with ${framework}`,
        'Build with Vite, or use another delivery mode'
      ),
    };
  }
  if (!compileTimeHash) {
    return {
      error: configError(
        'compileTimeHash is false, and each slot is the hash computed at build time',
        'Remove compileTimeHash: false'
      ),
    };
  }
  const output = gtConfig?.files?.gt?.output;
  if (!output?.includes('[locale]')) {
    return {
      error: configError(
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
      error: configError(
        'gt.config.json lists no locale other than the default one',
        'Add the locales to translate into under locales'
      ),
    };
  }
  return {
    defaultLocale,
    targetLocales,
    output,
    cookieName: options.cookieName ?? defaultLocaleCookieName,
    enableI18nCookieName:
      options.enableI18nCookieName ?? defaultEnableI18nCookieName,
    cspNonce: options.cspNonce,
    edgeOptions: {
      chunkPrefix: options.chunkPrefix,
      headersPrefix: options.headersPrefix,
    },
    unspliced: new Set(),
    slots: new Map(),
    chunkSlots: new Map(),
  };
}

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
      configError(
        `the locale "${invalid}" cannot be part of a URL`,
        'Use locales made of a 2 or 3 letter language and letter or digit subtags'
      )
    );
  }
  const chunkPrefix =
    state.edgeOptions.chunkPrefix ?? edge.DEFAULT_CHUNK_PREFIX;
  state.edge = {
    chunkPrefix,
    headersPrefix:
      state.edgeOptions.headersPrefix ?? edge.DEFAULT_HEADERS_PREFIX,
    headerDeclaration: edge.DEFAULT_HEADER_DECLARATION,
    callee: edge.DEFAULT_LIVE_SWITCH_CALLEE,
    switchPath:
      chunkPrefix === edge.DEFAULT_CHUNK_PREFIX
        ? edge.DEFAULT_SWITCH_PATH
        : `${chunkPrefix}/switch`,
    maxBatch: edge.DEFAULT_LIVE_SWITCH_MAX_BATCH,
  };
  return state.edge;
}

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

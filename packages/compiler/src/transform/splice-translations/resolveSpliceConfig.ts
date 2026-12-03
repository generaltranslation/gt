import { defaultDefaultLocale } from '@generaltranslation/format/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  defaultEnableI18nCookieName,
  defaultLocaleCookieName,
} from 'gt-i18n/internal/cookies';
import type {
  GTConfig,
  GTSpliceDeliveryOptions,
  GTSpliceLiveSwitchOptions,
} from '../../config/pluginConfig';

const SUPPORTED_FRAMEWORKS = new Set(['vite']);
const JS_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const JS_RESERVED_WORDS = new Set([
  'arguments',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'eval',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'instanceof',
  'interface',
  'let',
  'new',
  'null',
  'package',
  'private',
  'protected',
  'public',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
]);
const RESERVED_SPLICE_IDENTIFIERS = new Set([
  '__gt',
  '__gtLive',
  '__gtR',
  '__gtL',
]);
const DEFAULT_LIVE_SWITCH_CALLEE = '__gtM';

export type SpliceSlotKind = 'jsx' | 'tree';

/** A message a call site reads from a slot of its chunk's header. */
export type SpliceSlotRecord = {
  hash: string;
  kind: SpliceSlotKind;
  /** What the default locale's header holds: the message tree, or null for JSX, which renders its children. */
  defaultValue: unknown;
};

/** Resolved live-switch settings matching gt-edge's manifest contract. */
export type SpliceLiveSwitchSettings = {
  callee: string;
  slotsPrefix: string;
  switchPath: string;
  maxBatch: number;
  slotsCacheControl: string;
};

/** Where gt-edge serves a build's chunks and headers from, and how it reads them. */
export type SpliceEdgeSettings = {
  chunkPrefix: string;
  headersPrefix: string;
  localeHeader: string;
  headerDeclaration: string;
  liveSwitch: SpliceLiveSwitchSettings | null;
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
  /** Raw liveSwitch options given by the user, or null when liveSwitch is disabled. */
  liveSwitchOptions: GTSpliceLiveSwitchOptions | null;
  /** Live-switch helper identifier available during module transforms, or null when disabled. */
  liveSwitchCallee: string | null;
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
  let liveSwitchOptions: GTSpliceLiveSwitchOptions | null = null;
  if (options.liveSwitch !== false) {
    const raw =
      typeof options.liveSwitch === 'object' && options.liveSwitch !== null
        ? options.liveSwitch
        : {};
    if (raw.callee !== undefined) {
      if (!JS_IDENTIFIER.test(raw.callee)) {
        return {
          error: createSpliceConfigError(
            `liveSwitch.callee "${raw.callee}" is not a valid JavaScript identifier`,
            'Set liveSwitch.callee to a valid JavaScript identifier such as "__gtM"'
          ),
        };
      }
      if (JS_RESERVED_WORDS.has(raw.callee)) {
        return {
          error: createSpliceConfigError(
            `liveSwitch.callee "${raw.callee}" is a reserved JavaScript keyword`,
            'Set liveSwitch.callee to a non-reserved JavaScript identifier such as "__gtM"'
          ),
        };
      }
      if (RESERVED_SPLICE_IDENTIFIERS.has(raw.callee)) {
        return {
          error: createSpliceConfigError(
            `liveSwitch.callee "${raw.callee}" collides with a reserved splice runtime identifier`,
            'Choose a different identifier for liveSwitch.callee such as "__gtM"'
          ),
        };
      }
    }
    if (
      raw.maxBatch !== undefined &&
      (!Number.isSafeInteger(raw.maxBatch) || raw.maxBatch <= 0)
    ) {
      return {
        error: createSpliceConfigError(
          `liveSwitch.maxBatch must be a positive integer`,
          'Set liveSwitch.maxBatch to a positive integer'
        ),
      };
    }
    liveSwitchOptions = { ...raw };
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
    liveSwitchOptions,
    liveSwitchCallee:
      liveSwitchOptions === null
        ? null
        : (liveSwitchOptions.callee ?? DEFAULT_LIVE_SWITCH_CALLEE),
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
  const { edgeOptions, liveSwitchOptions } = state;
  const chunkPrefix = edgeOptions.chunkPrefix ?? edge.DEFAULT_CHUNK_PREFIX;
  const liveSwitch: SpliceLiveSwitchSettings | null =
    liveSwitchOptions === null
      ? null
      : {
          callee: liveSwitchOptions.callee ?? edge.DEFAULT_LIVE_SWITCH_CALLEE,
          slotsPrefix: liveSwitchOptions.slotsPrefix ?? `${chunkPrefix}/slots`,
          switchPath: liveSwitchOptions.switchPath ?? `${chunkPrefix}/switch`,
          maxBatch:
            liveSwitchOptions.maxBatch ?? edge.DEFAULT_LIVE_SWITCH_MAX_BATCH,
          slotsCacheControl:
            liveSwitchOptions.slotsCacheControl ??
            edge.DEFAULT_SLOTS_CACHE_CONTROL,
        };
  state.liveSwitchCallee = liveSwitch?.callee ?? null;
  state.edge = {
    chunkPrefix,
    headersPrefix: edgeOptions.headersPrefix ?? edge.DEFAULT_HEADERS_PREFIX,
    localeHeader: edgeOptions.localeHeader ?? edge.DEFAULT_LOCALE_HEADER,
    headerDeclaration: edge.DEFAULT_HEADER_DECLARATION,
    liveSwitch,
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

// `generaltranslation` language toolkit
// © 2026, General Translation, Inc.

// ----- IMPORTS ----- //

import type { LocaleConfig } from '@generaltranslation/format';
import { snapshotLocaleConfig } from '@generaltranslation/format/internal';
import type { TranslateManyResult } from './types-dir/api/translateMany';
import type { TranslationResult } from './types-dir/api/translate';
import type {
  TranslateManyEntry,
  TranslateOptions,
} from './types-dir/api/entry';
import { DEFAULT_TIMEOUT_MS } from '@generaltranslation/api/internal/runtime';
import { resolveServiceLocale } from './client/resolveServiceLocale';
import type { GTCredentials, GTProjectConfig } from './client/clientConfig';
import {
  noScopeIdProvidedError,
  noSourceLocaleProvidedError,
  noTargetLocaleProvidedError,
} from './logging/errors';
import { defaultRuntimeApiUrl } from './settings/settingsUrls';
import {
  translateEntries,
  type RuntimeTranslateCall,
} from './translate/runtimeTranslate';

export type { GTCredentials, GTProjectConfig } from './client/clientConfig';

// ============================================================ //
//                       Runtime Class                          //
// ============================================================ //

/**
 * Runtime translation for one project: `translate` and `translateMany`.
 *
 * Browser-facing SDK code constructs this class (via `generaltranslation/runtime`)
 * so production bundles do not ship the project/file management API client
 * that `GeneralTranslation` uses. For formatting and locale helpers, use `GTIntl`.
 *
 * @example
 * const runtime = new GTRuntime({ apiKey, projectId, localeConfig: { defaultLocale: 'en' } });
 * const result = await runtime.translate('Hello, world!', 'es');
 */
export class GTRuntime {
  readonly projectId: string;
  readonly baseUrl?: string;
  /** A frozen copy of the locale configuration this instance was created with. */
  readonly localeConfig: Readonly<LocaleConfig>;
  private readonly credentials: GTCredentials;

  /**
   * @param params - Credentials, the project, and optionally the locale configuration and base URL.
   * @throws {Error} If `projectId` is empty or blank.
   */
  constructor(params: GTProjectConfig) {
    const { projectId, apiKey, userTokenProvider } = params;
    if (!projectId.trim()) throw new Error(noScopeIdProvidedError('project'));
    this.projectId = projectId;
    this.baseUrl = params.baseUrl;
    this.localeConfig = snapshotLocaleConfig(params.localeConfig ?? {});
    this.credentials = Object.freeze(
      apiKey === undefined ? { userTokenProvider } : { apiKey }
    );
    // Subclasses freeze themselves after assigning their own fields.
    if (new.target === GTRuntime) Object.freeze(this);
  }

  /**
   * Translates one entry into the target locale.
   *
   * @param source - Plain string or an object with source content and optional metadata.
   * @param options - Target locale string or an object with targetLocale and optional sourceLocale and modelProvider.
   * @param timeout - Request timeout in milliseconds. A value of 0 is passed literally.
   * @returns The translation or an entry-level error.
   *
   * @example
   * const result = await runtime.translate('Hello, world!', 'es');
   *
   * @example
   * const result = await runtime.translate(
   *   {
   *     source: 'Hello, world!',
   *     metadata: { dataFormat: 'ICU', context: 'A formal greeting' },
   *   },
   *   'es'
   * );
   */
  async translate(
    source: TranslateManyEntry,
    options: string | TranslateOptions,
    /** @defaultValue DEFAULT_TIMEOUT_MS */
    timeout?: number
  ): Promise<TranslationResult> {
    const [result] = await translateEntries(
      this.resolveTranslateCall(options, timeout),
      [source]
    );
    return result;
  }

  /**
   * Translates multiple entries into the target locale.
   *
   * @param sources - Non-empty array or hash-keyed record of strings or objects with source content and optional metadata.
   * @param options - Target locale string or translation options applied to the entire batch.
   * @param timeout - Timeout in milliseconds for each batched HTTP request. A value of 0 is passed literally.
   * @returns Results in input order for an array, or under the original keys for a record.
   *
   * @example
   * const result = await runtime.translateMany(['Hello, world!', 'Goodbye, world!'], 'es');
   *
   * @example
   * const result = await runtime.translateMany(
   *   { 'my-hash': 'Hello, world!' },
   *   { targetLocale: 'es' }
   * );
   */
  async translateMany(
    sources: TranslateManyEntry[],
    options: string | TranslateOptions,
    /** @defaultValue DEFAULT_TIMEOUT_MS */
    timeout?: number
  ): Promise<TranslateManyResult>;
  async translateMany(
    sources: Record<string, TranslateManyEntry>,
    options: string | TranslateOptions,
    timeout?: number
  ): Promise<Record<string, TranslationResult>>;
  async translateMany(
    sources: TranslateManyEntry[] | Record<string, TranslateManyEntry>,
    options: string | TranslateOptions,
    timeout?: number
  ): Promise<TranslateManyResult | Record<string, TranslationResult>> {
    return translateEntries(
      this.resolveTranslateCall(options, timeout),
      sources
    );
  }

  /** Resolves a call's options against this runtime's configuration. */
  private resolveTranslateCall(
    options: string | TranslateOptions,
    timeout: number | undefined
  ): RuntimeTranslateCall {
    const callOptions =
      typeof options === 'string' ? { targetLocale: options } : options;
    if (!callOptions.targetLocale) {
      throw new Error(noTargetLocaleProvidedError);
    }
    const { customMapping, defaultLocale } = this.localeConfig;
    const sourceLocale = callOptions.sourceLocale || defaultLocale;
    if (!sourceLocale) throw new Error(noSourceLocaleProvidedError);
    return {
      ...this.credentials,
      projectId: this.projectId,
      baseUrl: this.baseUrl || defaultRuntimeApiUrl,
      targetLocale: resolveServiceLocale(
        callOptions.targetLocale,
        customMapping
      ),
      sourceLocale: resolveServiceLocale(sourceLocale, customMapping),
      modelProvider: callOptions.modelProvider,
      timeoutMs: timeout ?? DEFAULT_TIMEOUT_MS,
    };
  }
}

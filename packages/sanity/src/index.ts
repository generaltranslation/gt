import type { PortableTextHtmlComponents } from '@portabletext/to-html';
import type { GTConfig } from 'generaltranslation';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { GTIntl } from 'generaltranslation/internal';
import { formatLocaleLabel } from './utils/localeDisplay';
import { lazy } from 'react';
import { definePlugin } from 'sanity';
import { route } from 'sanity/router';
import { translateAction } from './actions/translateAction';
import {
  configureGt,
  DEFAULT_TRANSLATION_PREFERENCES,
  pluginConfig,
} from './adapter/core';
import type {
  DedupeFields,
  IgnoreFields,
  PreserveFields,
  SkipFields,
  TranslateDocumentFilter,
  FieldLevelTranslationMode,
} from './adapter/types';
import {
  buildInternationalizedArrayPlugin,
  resolveFieldLevelConfig,
} from './schema/fieldLevelConfig';
import type { GTFieldLevelLocalizationConfig } from './schema/fieldLevelConfig';
import './schema/schemaOptions';
import { documentInternationalization } from '@sanity/document-internationalization';
import type { CustomDeserializers } from './serialization/types';
import type { PreviewUrlConfig } from './translation/previewUrls';
import { resolveTargetLocales } from './utils/locales';
import { SECRETS_NAMESPACE } from './utils/shared';

// The tool imports Studio internals that must stay out of the Studio's initial load.
const TranslationsTool = lazy(async () => {
  const module = await import('./components/page/TranslationsTool');
  return { default: module.TranslationsTool };
});

// ===== Document Internationalization ===== //
export {
  useDocumentInternationalizationContext,
  DocumentInternationalizationMenu,
  useDeleteTranslationAction,
  useDuplicateWithTranslationsAction,
} from '@sanity/document-internationalization';
export { documentInternationalization };
export type {
  PluginConfig as DocumentInternationalizationConfig,
  Language,
  Metadata,
  TranslationReference,
} from '@sanity/document-internationalization';

// ===== Studio Structure ===== //
// Grouping translations by locale is opt-in: the structure tool's layout is
// owned by `structureTool({ structure })` in the Studio config, which a plugin
// cannot set on the user's behalf.
export { gtStructure, gtStructureItems } from './structure/localizedStructure';
export type { GTStructureOptions } from './structure/localizedStructure';

// ===== Serialization Helpers ===== //
export { TranslationTab as TranslationsTab } from './components/tab/TranslationsTab';
export { findLatestDraft } from './configuration/utils/findLatestDraft';
export { BaseDocumentSerializer } from './serialization/serialize/index';
export { BaseDocumentDeserializer } from './serialization/deserialize/BaseDocumentDeserializer';
export { BaseDocumentMerger } from './serialization/BaseDocumentMerger';
export {
  defaultStopTypes,
  customSerializers,
} from './serialization/BaseSerializationConfig';
export { attachGTData, detachGTData } from './serialization/data';
export { translateAction };
export type { Secrets, TranslationFunctionContext } from './types/types';
export type { SerializedDocument } from './serialization/types';
export type { PreviewUrlConfig } from './translation/previewUrls';

// ===== Field-Level (Internationalized Array) Localization ===== //
// gt-sanity configures the reference plugin rather than shipping its own UI;
// the plugin and its types are re-exported for direct/advanced use.
export {
  internationalizedArray,
  internationalizedArrayLanguageFilter,
  isInternationalizedArrayItemType,
} from 'sanity-plugin-internationalized-array';
export type {
  PluginConfig as InternationalizedArrayPluginConfig,
  Language as InternationalizedArrayLanguage,
} from 'sanity-plugin-internationalized-array';
export type {
  GTFieldLevelLocalizationConfig,
  FieldLevelFieldType,
} from './schema/fieldLevelConfig';
export type { GTSchemaFieldOptions } from './schema/schemaOptions';
export type { FieldLevelTranslationMode };

// The gt.config.json keys are accepted so users can spread the file directly;
// defaultLocale is an alias for sourceLocale, and one of the two is required.
export type GTPluginConfig = Pick<GTConfig, 'customMapping'> &
  Required<Pick<GTConfig, 'locales'>> &
  (
    | { sourceLocale: string; defaultLocale?: string }
    | { defaultLocale: string; sourceLocale?: string }
  ) & {
    /**
     * Allow documents written in a locale other than `sourceLocale` to be translated
     * from the Translate dialog on that document.
     * @defaultValue false
     */
    allowNonDefaultSourceLocales?: boolean;
    /**
     * Document IDs treated as singletons.
     * @defaultValue []
     */
    singletons?: string[];
    /**
     * Derives each translated singleton's document ID from its source ID and target locale.
     */
    singletonMapping?: (sourceDocumentId: string, locale: string) => string;
    /**
     * Fields copied from source once, then kept as the translation has them.
     * @defaultValue []
     */
    ignoreFields?: IgnoreFields[];
    /**
     * Fields copied from source and made unique per locale.
     * @defaultValue []
     */
    dedupeFields?: DedupeFields[];
    /**
     * Fields never written to translated documents during import.
     * @defaultValue []
     */
    skipFields?: SkipFields[];
    /**
     * Fields copied from source on every import.
     * @defaultValue []
     */
    preserveFields?: PreserveFields[];
    /**
     * Document field storing each document-level translation's locale.
     * @defaultValue 'language'
     */
    languageField?: string;
    /**
     * Filters which documents can be translated.
     * @defaultValue []
     */
    translateDocuments?: TranslateDocumentFilter[] | string[];
    /**
     * The `_id` of the private Sanity document holding General Translation credentials.
     * @defaultValue 'generaltranslation.secrets'
     */
    secretsNamespace?: string;
    /**
     * Extra schema types preserved without translating, appended to `defaultStopTypes`.
     * @defaultValue []
     */
    additionalStopTypes?: string[];
    /**
     * Custom `@portabletext/to-html` serializers merged with defaults.
     * @defaultValue {}
     */
    additionalSerializers?: Partial<PortableTextHtmlComponents>;
    /**
     * Custom HTML deserializers keyed by Sanity type.
     * @defaultValue {}
     */
    additionalDeserializers?: CustomDeserializers;
    /**
     * Extra `@portabletext/block-tools` deserializer rules appended to built-in rules.
     * @defaultValue []
     */
    additionalBlockDeserializers?: unknown[];
    /**
     * Automatically register `@sanity/document-internationalization` with language badges,
     * translation menus, and per-locale templates for `translateDocuments` types.
     * @defaultValue true
     */
    showDocumentInternationalization?: boolean;
    /**
     * Field-level (internationalized-array) localization options forwarded to
     * `sanity-plugin-internationalized-array`.
     */
    fieldLevelLocalization?: GTFieldLevelLocalizationConfig;
    /**
     * Choose document-level, field-level, or mixed translation.
     * @defaultValue 'document'
     */
    translationLevel?: FieldLevelTranslationMode;
    /**
     * Document types that use field-level localization when `translationLevel` is `'mixed'`.
     * @defaultValue []
     */
    fieldLevelDocuments?: TranslateDocumentFilter[] | string[];
    /**
     * Initial state of the Save local edits toggle.
     * @defaultValue false
     */
    preserveExistingTranslations?: boolean;
    /**
     * Initial state of automatic translation-status polling.
     * @defaultValue true
     */
    autoRefresh?: boolean;
    /**
     * Initial state of automatic import when a translation completes.
     * @defaultValue true
     */
    autoImport?: boolean;
    /**
     * Initial state of reference patching after import.
     * @defaultValue false
     */
    autoPatchReferences?: boolean;
    /**
     * Initial state of publishing translated documents after import.
     * @defaultValue false
     */
    autoPublish?: boolean;
    /**
     * Maps document types to site URLs so reviewers can open each string in context.
     */
    previewUrl?: PreviewUrlConfig;
  };

/**
 * Usage in `sanity.config.ts` (or .js)
 *
 * ```ts
 * import {defineConfig} from 'sanity'
 * import {gtPlugin} from 'gt-sanity'
 *
 * export default defineConfig({
 *   // ...
 *   plugins: [gtPlugin()],
 * })
 * ```
 */
export const gtPlugin = definePlugin<GTPluginConfig>(
  ({
    languageField = 'language',
    sourceLocale,
    defaultLocale,
    locales,
    customMapping,
    singletons,
    singletonMapping,
    ignoreFields,
    dedupeFields,
    skipFields,
    preserveFields,
    translateDocuments,
    secretsNamespace = SECRETS_NAMESPACE,
    additionalStopTypes = [],
    additionalSerializers = {},
    additionalDeserializers = {},
    additionalBlockDeserializers = [],
    showDocumentInternationalization = true,
    fieldLevelLocalization,
    translationLevel = 'document',
    fieldLevelDocuments,
    preserveExistingTranslations = DEFAULT_TRANSLATION_PREFERENCES.preserveExistingTranslations,
    autoRefresh = DEFAULT_TRANSLATION_PREFERENCES.autoRefresh,
    autoImport = DEFAULT_TRANSLATION_PREFERENCES.autoImport,
    autoPatchReferences = DEFAULT_TRANSLATION_PREFERENCES.autoPatchReferences,
    autoPublish = DEFAULT_TRANSLATION_PREFERENCES.autoPublish,
    allowNonDefaultSourceLocales = false,
    previewUrl,
  }) => {
    // Resolve sourceLocale: explicit sourceLocale > defaultLocale (from gt.config.json)
    const resolvedSourceLocale = sourceLocale ?? defaultLocale;
    if (!resolvedSourceLocale) {
      throw new Error(
        createDiagnosticMessage({
          source: 'gt-sanity',
          severity: 'Error',
          whatHappened: 'gtPlugin() was given no source locale',
          why: 'GT assumes no language for your source documents',
          fix: 'Pass sourceLocale, or defaultLocale as in gt.config.json, to gtPlugin()',
        })
      );
    }

    // `locales` holds translation targets only. Drop duplicates and the source
    // locale before anything downstream sees them — a repeated locale reaches
    // the Studio as a duplicate language and breaks the translations UI.
    const targetLocales = resolveTargetLocales(resolvedSourceLocale, locales);

    // Normalize translateDocuments: string[] → TranslateDocumentFilter[]
    const normalizeFilters = (
      entries: (TranslateDocumentFilter | string)[] | undefined
    ): TranslateDocumentFilter[] | undefined =>
      entries
        ?.map((entry) => (typeof entry === 'string' ? { type: entry } : entry))
        .filter((filter) => filter.documentId || filter.type);

    const normalizedTranslateDocuments = normalizeFilters(translateDocuments);
    const normalizedFieldLevelDocuments =
      normalizeFilters(fieldLevelDocuments) ?? [];

    const fieldLevelConfig = resolveFieldLevelConfig(fieldLevelLocalization);

    pluginConfig.init(
      secretsNamespace,
      languageField,
      resolvedSourceLocale,
      targetLocales,
      singletons || [],
      // singletons is a string array of singleton document ids
      singletonMapping ||
        ((sourceDocumentId, locale) => `${sourceDocumentId}-${locale}`),
      ignoreFields || [],
      dedupeFields || [],
      skipFields || [],
      normalizedTranslateDocuments || [],
      additionalStopTypes,
      additionalSerializers,
      additionalDeserializers,
      additionalBlockDeserializers,
      translationLevel,
      normalizedFieldLevelDocuments,
      {
        autoRefresh,
        autoImport,
        autoPatchReferences,
        autoPublish,
        preserveExistingTranslations,
      },
      allowNonDefaultSourceLocales,
      previewUrl ?? null,
      preserveFields || []
    );
    configureGt(
      new GTIntl({ defaultLocale: resolvedSourceLocale, customMapping })
    );

    // Document types localized in place via internationalized arrays must NOT
    // get @sanity/document-internationalization (language badges + per-locale
    // documents). Build the set of array-localized types from translationLevel.
    const arrayLocalizedTypes = new Set<string>();
    if (translationLevel === 'internationalizedArray') {
      normalizedTranslateDocuments
        ?.map((filter) => filter.type)
        .filter((type): type is string => !!type)
        .forEach((type) => arrayLocalizedTypes.add(type));
    } else if (translationLevel === 'mixed') {
      normalizedFieldLevelDocuments
        .map((filter) => filter.type)
        .filter((type): type is string => !!type)
        .forEach((type) => arrayLocalizedTypes.add(type));
    }

    // Auto-add document internationalization plugin
    const plugins = [];
    if (showDocumentInternationalization) {
      const schemaTypes =
        normalizedTranslateDocuments
          ?.map((filter) => filter.type)
          .filter((type): type is string => !!type)
          .filter((type) => !arrayLocalizedTypes.has(type)) ?? [];
      if (schemaTypes.length > 0) {
        const allLocales = [resolvedSourceLocale, ...targetLocales];
        const supportedLanguages = allLocales.map((locale) => {
          return {
            id: locale,
            title: formatLocaleLabel(locale),
          };
        });
        plugins.push(
          documentInternationalization({
            supportedLanguages,
            schemaTypes,
            languageField,
          })
        );
      }
    }

    // Field-level localization is provided by the reference plugin,
    // configured from gtPlugin's locales. Users who already register
    // sanity-plugin-internationalized-array themselves should leave this
    // disabled — translation only reads the stored data shape.
    if (fieldLevelConfig.enabled) {
      plugins.push(
        buildInternationalizedArrayPlugin(
          fieldLevelConfig,
          resolvedSourceLocale,
          targetLocales,
          customMapping
        )
      );
    }

    return {
      name: 'gt-sanity',
      plugins,
      tools: [
        {
          name: 'translations',
          title: 'Translations',
          component: TranslationsTool,
          router: route.create('/*'),
        },
      ],
      document: {
        actions: (prev) => {
          return [...prev, translateAction];
        },
      },
    };
  }
);

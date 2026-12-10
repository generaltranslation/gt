import type { PortableTextHtmlComponents } from '@portabletext/to-html';
import { getLocaleProperties } from 'generaltranslation';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { libraryDefaultLocale } from 'generaltranslation/internal';
import { formatLocalePropertiesLabel } from './utils/localeDisplay';
import { definePlugin } from 'sanity';
import { route } from 'sanity/router';
import { translateAction } from './actions/translateAction';
import {
  DEFAULT_TRANSLATION_PREFERENCES,
  gt,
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
import TranslationsTool from './components/page/TranslationsTool';
import { documentInternationalization } from './documentInternationalization';
import type { CustomDeserializers } from './serialization/types';
import type { PreviewUrlConfig } from './translation/previewUrls';
import { resolveTargetLocales } from './utils/locales';
import { SECRETS_NAMESPACE } from './utils/shared';

// ===== Document Internationalization ===== //
export {
  useDocumentInternationalizationContext,
  DocumentInternationalizationMenu,
  useDeleteTranslationAction,
  useDuplicateWithTranslationsAction,
} from './documentInternationalization';
export { documentInternationalization };
export type {
  DocumentInternationalizationConfig,
  Language,
  Metadata,
  TranslationReference,
} from './documentInternationalization';

// ===== Studio Structure ===== //
// Grouping translations by locale is opt-in: the structure tool's layout is
// owned by `structureTool({ structure })` in the Studio config, which a plugin
// cannot set on the user's behalf.
export { gtStructure, gtStructureItems } from './structure/localizedStructure';
export type { GTStructureOptions } from './structure/localizedStructure';

// ===== Serialization Helpers ===== //
export { default as TranslationsTab } from './components/tab/TranslationsTab';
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
export type {
  Secrets,
  Adapter,
  ExportForTranslation,
  ImportTranslation,
  TranslationFunctionContext,
  TranslationsTabConfigOptions,
} from './types';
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

export type GTPluginConfig = Omit<
  Parameters<typeof gt.setConfig>[0],
  'locales'
> & {
  locales: string[];
  // Alias for sourceLocale — accepted so users can spread gt.config.json directly.
  defaultLocale?: string;
  /**
   * Let documents written in a locale other than `sourceLocale` be translated
   * from the Translate dialog on that document. Off by default: only
   * `sourceLocale` documents can be translated.
   *
   * Each translation group (a `translation.metadata` document) has exactly one
   * original: its `sourceLocale` document, or — once gt-sanity translates a
   * document written in another locale — that document, recorded on the
   * group's metadata as `gtSourceLanguage`. Every other document in a group is
   * a translation and cannot be translated from. Translate All, Save Local
   * Edits and field-level (internationalized-array) localization only
   * translate from `sourceLocale`.
   *
   * Turning this off again after groups have been marked is not supported:
   * translations of an original in another locale can then be treated as
   * originals again.
   *
   * Defaults to false.
   */
  allowNonDefaultSourceLocales?: boolean;
  singletons?: string[];
  // Optional mapping function to map source document ids to translated singleton document ids
  // By default, the translated singleton document is is `${sourceDocumentId}-${locale}`
  singletonMapping?: (sourceDocumentId: string, locale: string) => string;
  ignoreFields?: IgnoreFields[];
  dedupeFields?: DedupeFields[];
  skipFields?: SkipFields[];
  preserveFields?: PreserveFields[];
  languageField?: string;
  translateDocuments?: TranslateDocumentFilter[] | string[];
  secretsNamespace?: string;
  additionalStopTypes?: string[];
  additionalSerializers?: Partial<PortableTextHtmlComponents>;
  additionalDeserializers?: CustomDeserializers;
  additionalBlockDeserializers?: unknown[];
  // When true (default), automatically adds the @sanity/document-internationalization plugin
  // with language badges, translation menu, and per-language templates.
  // Requires translateDocuments to specify which document types to enable translations for.
  showDocumentInternationalization?: boolean;
  // Field-level (internationalized-array) localization. When enabled,
  // auto-configures sanity-plugin-internationalized-array (the reference
  // plugin, which owns the schema types and Studio UI) from this plugin's
  // locales. Leave disabled if you register that plugin yourself.
  // `fieldLevelLocalization` is a descriptive alias for the same config.
  internationalizedArray?: GTFieldLevelLocalizationConfig;
  fieldLevelLocalization?: GTFieldLevelLocalizationConfig;
  // How matched documents are translated. Independent from schema setup:
  // enabling `internationalizedArray` only adds editable fields; routing
  // translation through the array path requires opting in here. Default 'document'.
  translationLevel?: FieldLevelTranslationMode;
  // In 'mixed' mode, the document types that use the internationalized-array
  // strategy; everything else stays document-level.
  fieldLevelDocuments?: TranslateDocumentFilter[] | string[];
  // Sets the initial state of the "Local translations win" toggle. When on,
  // the translations currently in Sanity are uploaded to General Translation
  // before a translation run, so they become the baseline the next translation
  // reuses. Local content overwrites whatever General Translation holds for
  // that source version, including a completed translation that has not been
  // imported yet. Off by default; the toggle can be flipped per session.
  preserveExistingTranslations?: boolean;
  // Starting state of the automatic actions in the translations UI. These are
  // defaults, not locks: a change the user makes in the Studio is remembered in
  // localStorage (per project and dataset) and preferred on their next visit.
  // Defaults to true.
  autoRefresh?: boolean;
  // Import a translation as soon as it completes. Defaults to true.
  autoImport?: boolean;
  // Repoint references to their translated counterparts after import. Defaults
  // to FALSE — when a translated document has already been published and has no
  // draft, the rewrite is applied to a draft seeded from it, so this edits
  // documents you may consider finished.
  autoPatchReferences?: boolean;
  // Publish translated documents after import. Defaults to FALSE — publishing
  // is the one automatic action that puts content in front of readers and
  // cannot be undone by turning the switch back off.
  autoPublish?: boolean;
  // The site page each source document is shown on, sent to General
  // Translation so reviewers can open a string where it appears.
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
    apiKey,
    projectId,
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
    internationalizedArray,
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
    // Resolve sourceLocale: explicit sourceLocale > defaultLocale (from gt.config.json) > library default
    const resolvedSourceLocale =
      sourceLocale ?? defaultLocale ?? libraryDefaultLocale;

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

    // `internationalizedArray` and `fieldLevelLocalization` are aliases.
    const rawFieldLevelConfig =
      internationalizedArray ?? fieldLevelLocalization;
    warnOnRemovedFieldLevelOptions(rawFieldLevelConfig);
    const fieldLevelConfig = resolveFieldLevelConfig(rawFieldLevelConfig);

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
    gt.setConfig({
      sourceLocale: resolvedSourceLocale,
      customMapping: customMapping,
      apiKey: apiKey,
      projectId: projectId,
    });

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
          const props = getLocaleProperties(
            locale,
            resolvedSourceLocale,
            customMapping
          );
          return {
            id: locale,
            title: formatLocalePropertiesLabel(
              locale,
              props,
              customMapping?.[locale]
            ),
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

// Options that existed while gt-sanity shipped its own field-level UI (v2.1.x)
// and have no equivalent in sanity-plugin-internationalized-array.
const REMOVED_FIELD_LEVEL_OPTIONS = [
  'typePrefix',
  'includeCompatibilityTypes',
  'components',
] as const;

function warnOnRemovedFieldLevelOptions(
  config: GTFieldLevelLocalizationConfig | undefined
): void {
  if (!config) return;
  const removed = REMOVED_FIELD_LEVEL_OPTIONS.filter(
    (key) => (config as Record<string, unknown>)[key] !== undefined
  );
  if (removed.length === 0) return;
  console.warn(
    createDiagnosticMessage({
      source: 'gt-sanity',
      severity: 'Warning',
      whatHappened: `Ignored unsupported field-level localization ${removed.length === 1 ? 'option' : 'options'}`,
      why: 'field-level localization is now provided by sanity-plugin-internationalized-array, which has no equivalent for these options',
      fix: 'Remove them from the gtPlugin configuration',
      details: removed,
    })
  );
}

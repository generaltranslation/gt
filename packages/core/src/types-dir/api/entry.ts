import type {
  ModelProvider,
  RuntimeFileFormat,
  TranslateContentData,
} from '@generaltranslation/api';
import type { Content, DataFormat } from '@generaltranslation/format';

type ActionType = NonNullable<
  NonNullable<
    TranslateContentData['body']['requests'][number]['metadata']
  >['actionType']
>;

/**
 * Per-entry metadata attached to an object `TranslateManyEntry` when calling
 * `translate()` or `translateMany()`.
 */
export type EntryMetadata = {
  /** Custom application-defined identifier for the message. */
  id?: string;
  /** Precomputed content hash identifying the message in translation storage. Computed automatically when omitted. */
  hash?: string;
  /** Disambiguation guidance for the translator, such as UI placement or tone. */
  context?: string;
  /** Soft character budget target for the translated output. Not allowed with `fileFormat`. */
  maxChars?: number;
  /**
   * Format of `source` content. Required for non-plain content such as `'ICU'`, `'I18NEXT'`, `'JSX'`, or `'MESSAGE_TREE'`.
   * @defaultValue 'STRING'
   */
  dataFormat?: DataFormat;
  /** Set to `'MD'` or `'MDX'` when `source` is a Markdown or MDX document. Requires `dataFormat: 'STRING'` or omitted `dataFormat`. */
  fileFormat?: RuntimeFileFormat;
  /**
   * Translation latency versus quality mode: `'fast'` (lower latency) or `'standard'` (full quality).
   * @defaultValue 'fast'
   */
  actionType?: ActionType;
};

export type RuntimeTranslateManyOptions = {
  /** Source locale of the input content. Overrides `localeConfig.defaultLocale` for this call. */
  sourceLocale?: string;
  /** AI model provider override for this translation request. Requires an Enterprise plan. */
  modelProvider?: ModelProvider;
};

export type TranslateOptions = RuntimeTranslateManyOptions & {
  /** BCP 47 locale tag or `customMapping` alias to translate into. */
  targetLocale: string;
};

/**
 * Input item for `translate()` and `translateMany()`. Can be a plain string or
 * an object with `source` content and optional entry `metadata`.
 */
export type TranslateManyEntry =
  | string
  | {
      /** Content to translate in any supported data format. */
      source: Content;
      /** Per-entry format, context, character budget, hash, ID, or action type. */
      metadata?: EntryMetadata;
    };

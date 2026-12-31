import type { JsxChildren } from '@generaltranslation/format';
import type { MessageTree } from '@generaltranslation/icu';
import type { Updates } from 'generaltranslation';
import type { MessageTreeHashMetadata } from 'generaltranslation/id';

/**
 * Minimal structural view of the Svelte 5 modern AST. Only the fields the
 * extractor reads are declared, so any compatible `svelte/compiler` version
 * can supply the parser.
 */
export type SvelteNode = {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
};

type SvelteFragment = {
  type: 'Fragment';
  nodes: SvelteNode[];
};

type SvelteAttributeValue =
  | true
  | SvelteNode
  | (SvelteNode & { data?: string; raw?: string })[];

export type SvelteAttribute = SvelteNode & {
  name: string;
  value: SvelteAttributeValue;
};

export type SvelteElementNode = SvelteNode & {
  name: string;
  name_loc?: { end: { character: number } };
  attributes: SvelteNode[];
  fragment: SvelteFragment;
};

export type SvelteRoot = {
  fragment: SvelteFragment;
  /** The top-level `<style>` element. */
  css?: { start: number; end: number } | null;
  instance?: { content: { body: SvelteNode[] } } | null;
  module?: { content: { body: SvelteNode[] } } | null;
  /** The `<svelte:options>` element. */
  options?: { preserveWhitespace?: boolean; namespace?: string } | null;
};

/** The `parse` function from `svelte/compiler`. */
export type SvelteParse = (
  source: string,
  options: { modern: true; filename?: string }
) => unknown;

/** Static `<T>` metadata that affects the hash or extracted catalog entry. */
export type TranslationMetadata = {
  context?: string;
  id?: string;
  maxChars?: number;
  requiresReview?: boolean;
};

/** A source position for diagnostics. */
export type SourceLocation = {
  line: number;
  column: number;
  offset: number;
};

/** A problem that prevents a `<T>` or message from being translated. */
export type SvelteExtractionError = {
  whatHappened: string;
  fix?: string;
  location: SourceLocation;
};

/**
 * Runtime metadata passed to `<T>` as `_gtm`.
 * - `b`: per scoped element id, the Select/Plural kind and its source branch names.
 */
export type GTRuntimeMetadata = {
  b?: Record<string, { t: 'p' | 'o' | 's'; b: string[] }>;
};

/** Source lines around a call site, as the CLI uploads them. */
export type SourceCodeContext = {
  before: string;
  target: string;
  after: string;
};

/** One analyzed `<T>` call site. */
export type TranslationSite = {
  /** Serialized JSX children, identical to what React produces. */
  source: JsxChildren;
  /** Translation lookup hash. */
  hash: string;
  metadata: TranslationMetadata;
  location: SourceLocation;
  /** Present when `surroundingLineCount` is set. */
  sourceCode?: SourceCodeContext;
};

/** One native message from a tagged template or literal `msg()` call. */
export type StringSite = {
  source: MessageTree;
  hash: string;
  dataFormat: 'MESSAGE_TREE';
  metadata: MessageTreeHashMetadata &
    Pick<Updates[number]['metadata'], 'staticId'>;
  location: SourceLocation;
  /** Present when `surroundingLineCount` is set. */
  sourceCode?: SourceCodeContext;
};

export type SvelteAnalysis = {
  translations: TranslationSite[];
  strings: StringSite[];
  errors: SvelteExtractionError[];
  /** Problems that left content out of the extraction without failing it. */
  warnings: SvelteExtractionError[];
};

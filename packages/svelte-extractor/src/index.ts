import { createRequire } from 'node:module';
import {
  analyzeSvelteSource as analyze,
  type AnalyzeSvelteSourceOptions,
} from './internal/source.js';
import type { SvelteAnalysis } from './internal/types.js';

export { transformSvelteSource } from './internal/source.js';
export type {
  AnalyzeSvelteSourceOptions,
  TransformSvelteSourceOptions,
  TransformSvelteSourceResult,
} from './internal/source.js';
export { findSvelteTags } from './internal/tags.js';
export type { SvelteTag } from './internal/tags.js';
export type {
  GTRuntimeMetadata,
  SourceCodeContext,
  SourceLocation,
  StringSite,
  SvelteAnalysis,
  SvelteExtractionError,
  SvelteParse,
  TranslationMetadata,
  TranslationSite,
} from './internal/types.js';

/** Extracts every translatable `<T>` and message from a Svelte component. */
export function analyzeSvelteSource(
  source: string,
  options: AnalyzeSvelteSourceOptions
): SvelteAnalysis {
  // The preprocessor also imports this entry, but only synchronous extraction needs Babel.
  const { extractMessageTemplates } = createRequire(import.meta.url)(
    '@generaltranslation/compiler/internal/messages'
  ) as typeof import('@generaltranslation/compiler/internal/messages');
  return analyze(source, { ...options, extractMessageTemplates });
}

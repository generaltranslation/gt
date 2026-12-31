// Core modules
import type { CallExpression } from '@babel/types';
import { PluginSettings } from '../config/pluginConfig';
import { Logger } from './Logger';
import { ErrorTracker } from './ErrorTracker';
import { ScopeTracker } from './ScopeTracker';
import type { ChunkTranslationsFile } from '../transform/chunk-translations/chunkTranslationsModule';

export interface TranslationJsx {
  call: CallExpression;
  hash: string;
  /** JSX children structure (serializable) */
  children?: unknown;
  id?: string;
  context?: string;
  requiresReview?: boolean;
  /** Descendant spread may change children, variable names, or translatable attributes at runtime */
  skipRuntimeTranslate?: boolean;
}

/**
 * Plugin state for processing files
 */
export interface TransformState {
  settings: PluginSettings;
  jsxTranslations: TranslationJsx[];
  scopeTracker: ScopeTracker;
  logger: Logger;
  errorTracker: ErrorTracker;
  statistics: {
    jsxElementCount: number;
    dynamicContentViolations: number;
    jsxInsertionsCount: number;
    runtimeTranslateCount: number;
    taggedTemplateHashInjectionsCount: number;
  };
  /** What this file imports to read chunk translations; set when it can import it. */
  chunkTranslations?: ChunkTranslationsFile;
  /** Debug: shared manifest map for hash → jsxChildren mapping (accumulated across files) */
  debugManifest?: Map<string, unknown>;
}

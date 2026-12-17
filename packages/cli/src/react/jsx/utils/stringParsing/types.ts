import type { Binding } from '@babel/traverse';
import type {
  CallExpression,
  ObjectExpression,
  TaggedTemplateExpression,
} from '@babel/types';
import { Updates } from 'generaltranslation';

/**
 * Immutable configuration options for string parsing.
 */
export type ParsingConfig = {
  file: string;
  vue?: {
    resolveHelper: (source: string, name: string) => string | undefined;
    variables: WeakMap<Binding, ObjectExpression | undefined>;
  };
  /**
   * If true, include surrounding source code lines as context for translations
   */
  includeSourceCodeContext?: boolean;
  /**
   * If true, a tagged-template message that cannot be extracted is an error
   * instead of a warning, as in `gt validate`
   */
  skippedMessagesAreErrors?: boolean;
};

/**
 * Collectors for updates, errors, and warnings.
 */
export type ParsingOutput = {
  updates: Updates;
  onMessage?: (
    file: string,
    node: TaggedTemplateExpression | CallExpression,
    updates: Updates,
    isMsg: boolean
  ) => void;
  errors: string[];
  warnings: Set<string>;
};

import * as t from '@babel/types';
import type { TransformState } from '../../state/types';
import { GT_IMPORT_SOURCES } from '../../utils/constants/gt/constants';
import { dropCatalogLoader } from '../chunk-translations/chunkTranslationsModule';
import type { SpliceSlotKind } from './resolveSpliceConfig';
import { createSlotPlaceholder } from './slotPlaceholders';

// The function gt-react starts a single-page app with
const INITIALIZE_SPA = 'initializeGTSPA';

// The hashes the compiler computes, which the build finds again in its chunks
const COMPUTED_HASH = /^[0-9a-f]{16}$/;

/**
 * Records a slot a call site reads and returns the placeholder it passes
 * until its chunk is rendered. Undefined for a hash the compiler did not
 * compute, which the call site keeps. A hash names its message, so a hash
 * recorded again has the same default value; a tree is kept over JSX's null.
 */
export function recordSpliceSlot(
  state: TransformState,
  hash: string,
  kind: SpliceSlotKind,
  defaultValue: unknown
): string | undefined {
  const splice = state.settings.spliceTranslations;
  if (!splice || !COMPUTED_HASH.test(hash)) return undefined;
  const recorded = splice.slots.get(hash);
  if (!recorded || (recorded.kind === 'jsx' && kind === 'tree')) {
    splice.slots.set(hash, { hash, kind, defaultValue });
  }
  return createSlotPlaceholder(hash);
}

/**
 * Takes `loadTranslations` out of each call of `initializeGTSPA` imported
 * from gt-react, so the bundler drops the catalogs it imports: a spliced
 * chunk carries its own messages. Returns whether the file changed.
 */
export function dropSpliceCatalogLoader(ast: t.File): boolean {
  let dropped = false;
  for (const statement of ast.program.body) {
    if (
      !t.isImportDeclaration(statement) ||
      statement.importKind === 'type' ||
      statement.source.value !== GT_IMPORT_SOURCES.GT_REACT
    ) {
      continue;
    }
    for (const specifier of statement.specifiers) {
      if (
        t.isImportSpecifier(specifier) &&
        specifier.importKind !== 'type' &&
        (t.isIdentifier(specifier.imported)
          ? specifier.imported.name
          : specifier.imported.value) === INITIALIZE_SPA &&
        dropCatalogLoader(ast, specifier.local.name)
      ) {
        dropped = true;
      }
    }
  }
  return dropped;
}

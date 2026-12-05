import { TraverseOptions } from '@babel/traverse';
import { TransformState } from '../state/types';
import {
  processImportDeclaration,
  ImportAnchor,
} from '../processing/runtime-translate/processImportDeclaration';
import { processProgram } from '../processing/runtime-translate/processProgram';
import { GT_IMPORT_SOURCES } from '../utils/constants/gt/constants';

const WEB_REACT_GT_SOURCES = new Set<GT_IMPORT_SOURCES>([
  GT_IMPORT_SOURCES.GT_REACT,
  GT_IMPORT_SOURCES.GT_NEXT,
  GT_IMPORT_SOURCES.GT_NEXT_SERVER,
  GT_IMPORT_SOURCES.GT_TANSTACK_START,
]);

/**
 * Runtime translate pass — injects GtInternalRuntimeTranslateJsx calls at the
 * module level for dev hot reload.
 *
 * For each extracted <T>, injects:
 * await Promise.all([
 *   GtInternalRuntimeTranslateJsx(children, { $context, $id }),
 * ])
 *
 * This pass does NOT use basePass — it doesn't need scope tracking and must not
 * reset ScopeTracker/StringCollector state via processProgram.
 */
export function runtimeTranslatePass(state: TransformState): TraverseOptions {
  let alreadyImported = false;
  let hasWebReactGtImport = false;
  const importAnchor: ImportAnchor = { path: null };

  const onImportFound = () => {
    alreadyImported = true;
  };

  return {
    ImportDeclaration: processImportDeclaration(
      onImportFound,
      importAnchor,
      (source) => {
        if (WEB_REACT_GT_SOURCES.has(source)) {
          hasWebReactGtImport = true;
        }
      }
    ),
    Program: processProgram({
      state,
      isAlreadyImported: () => alreadyImported,
      // Only inject an import from gt-react when the module already imports from a web React GT package (not native-only or gt-i18n).
      shouldSkip: () => !alreadyImported && !hasWebReactGtImport,
      importAnchor,
    }),
  };
}

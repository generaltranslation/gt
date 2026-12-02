import { TraverseOptions } from '@babel/traverse';
import { TransformState } from '../state/types';
import {
  processImportDeclaration,
  ImportAnchor,
} from '../processing/runtime-translate/processImportDeclaration';
import { processProgram } from '../processing/runtime-translate/processProgram';
import { GT_IMPORT_SOURCES } from '../utils/constants/gt/constants';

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
  let hasReactNativeImport = false;
  let hasNonNativeGtImport = false;
  const importAnchor: ImportAnchor = { path: null };

  const onImportFound = () => {
    alreadyImported = true;
  };

  return {
    ImportDeclaration: processImportDeclaration(
      onImportFound,
      importAnchor,
      (source) => {
        if (source === GT_IMPORT_SOURCES.GT_REACT_NATIVE) {
          hasReactNativeImport = true;
        } else {
          hasNonNativeGtImport = true;
        }
      }
    ),
    Program: processProgram({
      state,
      isAlreadyImported: () => alreadyImported,
      // Native-only modules do not depend on gt-react and gt-react-native does not export GtInternalRuntimeTranslateJsx.
      shouldSkip: () =>
        !alreadyImported && hasReactNativeImport && !hasNonNativeGtImport,
      importAnchor,
    }),
  };
}

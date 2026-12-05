import { NodePath, VisitNode } from '@babel/traverse';
import * as t from '@babel/types';
import { isGTImportSource } from '../../utils/constants/gt/helpers';
import {
  GT_IMPORT_SOURCES,
  GT_OTHER_FUNCTIONS,
} from '../../utils/constants/gt/constants';

/**
 * Tracks the import declaration path where the runtime translate function
 * was found (or injected). Used to insert the Promise.all right after it.
 */
export interface ImportAnchor {
  path: NodePath<t.ImportDeclaration> | null;
}

/**
 * Process import declarations during runtime translate pass.
 * Checks if GtInternalRuntimeTranslateJsx is already imported from a
 * recognized GT source.
 * Also captures the import path as an anchor for statement insertion.
 */
export function processImportDeclaration(
  onImportFound: () => void,
  importAnchor: ImportAnchor,
  onGtImportSource?: (source: GT_IMPORT_SOURCES) => void
): VisitNode<t.Node, t.ImportDeclaration> {
  const name = GT_OTHER_FUNCTIONS.GtInternalRuntimeTranslateJsx;

  const isType = (kind?: string | null) => kind === 'type' || kind === 'typeof';

  return (path) => {
    const source = path.node.source.value;
    if (!isGTImportSource(source)) return;
    if (
      isType(path.node.importKind) ||
      (path.node.specifiers.length > 0 &&
        path.node.specifiers.every(
          (specifier) =>
            t.isImportSpecifier(specifier) && isType(specifier.importKind)
        ))
    ) {
      return;
    }
    onGtImportSource?.(source);

    for (const specifier of path.node.specifiers) {
      if (
        t.isImportSpecifier(specifier) &&
        t.isIdentifier(specifier.imported, { name })
      ) {
        onImportFound();
        importAnchor.path = path;
      }
    }
  };
}

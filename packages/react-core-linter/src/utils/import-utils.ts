/**
 * Helpers for finding and managing GT import declarations in ESLint fixers.
 * Shared across rules that auto-fix by adding component imports.
 */

import { TSESTree } from '@typescript-eslint/utils';
import type { RuleFixer } from '@typescript-eslint/utils/ts-eslint';
import type { SourceCode } from '@typescript-eslint/utils/ts-eslint';
import {
  CORE_LIBRARY,
  isCompatSource,
  isGTLibrarySource,
} from './constants.js';

/**
 * Collects all import declarations whose source matches one of the
 * configured GT library names.
 */
export function getGTImportDecls(
  sourceCode: SourceCode,
  libs: readonly string[]
): TSESTree.ImportDeclaration[] {
  return sourceCode.ast.body.filter(
    (stmt): stmt is TSESTree.ImportDeclaration =>
      stmt.type === TSESTree.AST_NODE_TYPES.ImportDeclaration &&
      isGTLibrarySource(libs, stmt.source.value)
  );
}

/**
 * Searches across all GT import declarations for a named import specifier
 * matching `componentName`. Returns the specifier (which carries the local
 * alias) or undefined.
 */
function findImportedSpecifier(
  gtImportDecls: TSESTree.ImportDeclaration[],
  componentName: string
): TSESTree.ImportSpecifier | undefined {
  for (const decl of gtImportDecls) {
    const spec = decl.specifiers.find(
      (s): s is TSESTree.ImportSpecifier =>
        s.type === TSESTree.AST_NODE_TYPES.ImportSpecifier &&
        s.imported.type === TSESTree.AST_NODE_TYPES.Identifier &&
        s.imported.name === componentName
    );
    if (spec) return spec;
  }
  return undefined;
}

/**
 * Returns the local tag name for `componentName`. If the component is
 * already imported (possibly aliased), returns the alias. Otherwise
 * appends an import-fix to `fixes` and returns the name it imports it under:
 * the canonical one, or the first free of `GT<name>`, `GT<name>2` and so on
 * when the file binds that name already.
 *
 * NOTE: If no native GT import has named specifiers (e.g. namespace import
 * `import * as GT from 'gt-react'`), no import fix is emitted. The
 * generated JSX will reference the canonical name without a matching
 * import — this is acceptable because namespace imports don't currently
 * trigger the rule's component detection via `isGTFunction`.
 */
export function addComponentImport(
  gtImportDecls: TSESTree.ImportDeclaration[],
  componentName: string,
  fixes: ReturnType<RuleFixer['replaceText']>[],
  fixer: RuleFixer,
  isBound: (name: string) => boolean
): string {
  const spec = findImportedSpecifier(gtImportDecls, componentName);
  if (spec) return spec.local.name;
  // The file may bind the name already, to a UI component for one.
  let localName = componentName;
  for (let n = 1; isBound(localName); n += 1) {
    localName = `GT${componentName}${n === 1 ? '' : n}`;
  }
  // The core package and compat entries don't export components, and a
  // type-only import would make the component type-only.
  const target = gtImportDecls.find(
    (decl) =>
      decl.importKind !== 'type' &&
      decl.source.value !== CORE_LIBRARY &&
      !isCompatSource(decl.source.value)
  );
  if (target) {
    const namedSpecs = target.specifiers.filter(
      (s): s is TSESTree.ImportSpecifier =>
        s.type === TSESTree.AST_NODE_TYPES.ImportSpecifier
    );
    const lastNamed = namedSpecs[namedSpecs.length - 1];
    if (lastNamed) {
      fixes.push(
        fixer.insertTextAfter(
          lastNamed,
          localName === componentName
            ? `, ${componentName}`
            : `, ${componentName} as ${localName}`
        )
      );
    }
  }
  return localName;
}

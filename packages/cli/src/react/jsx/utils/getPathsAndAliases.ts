import traverseModule from '@babel/traverse';
import { NodePath } from '@babel/traverse';
import {
  GT_TRANSLATION_FUNCS,
  TRANSLATION_COMPONENT,
  INTERNAL_TRANSLATION_COMPONENT,
} from '../../jsx/utils/constants.js';
import { GTLibrary, isGTImportSource } from '../../../types/libraries.js';
import { extractImportName } from './parseAst.js';
import { resolveGtExportFromBinding } from './jsxParsing/resolveJsxTag.js';
import * as t from '@babel/types';

// Handle CommonJS/ESM interop
const traverse = traverseModule.default || traverseModule;

/**
 * Constructs tracking for gt related variables of interest
 * translationComponentPaths: these are just <T> components
 * importAliases: any other GT related imports
 */
export function getPathsAndAliases(
  ast: t.Node,
  pkgs: GTLibrary[]
): {
  importAliases: Record<string, string>;
  translationComponentPaths: Array<{
    localName: string;
    path: NodePath;
    originalName: string;
  }>;
} {
  // First pass: collect imports and process translation functions
  const importAliases: Record<string, string> = {};
  const translationComponentPaths: Array<{
    localName: string;
    path: NodePath;
    originalName: string;
  }> = [];

  traverse(ast, {
    ImportDeclaration(path) {
      if (isGTImportSource(path.node.source.value, pkgs)) {
        const importName = extractImportName(
          path.node,
          pkgs,
          GT_TRANSLATION_FUNCS
        );
        for (const name of importName) {
          if (
            name.original === TRANSLATION_COMPONENT ||
            name.original === INTERNAL_TRANSLATION_COMPONENT
          ) {
            translationComponentPaths.push({
              localName: name.local,
              path,
              originalName: name.original,
            });
          } else {
            importAliases[name.local] = name.original;
          }
        }
      }
    },
    VariableDeclarator(path) {
      const init = path.node.init;
      const call =
        t.isMemberExpression(init) && !init.computed ? init.object : init;
      if (
        !t.isCallExpression(call) ||
        !t.isIdentifier(call.callee, { name: 'require' }) ||
        path.scope.getBinding('require')
      )
        return;
      const source = call.arguments[0];
      if (
        call.arguments.length !== 1 ||
        !t.isStringLiteral(source) ||
        !isGTImportSource(source.value, pkgs)
      )
        return;
      for (const localName of Object.keys(
        t.getBindingIdentifiers(path.node.id)
      )) {
        const binding = path.scope.getBinding(localName);
        const originalName =
          binding && resolveGtExportFromBinding(binding, localName);
        if (!originalName) continue;
        if (
          originalName === TRANSLATION_COMPONENT ||
          originalName === INTERNAL_TRANSLATION_COMPONENT
        ) {
          translationComponentPaths.push({
            localName,
            originalName,
            path: path.parentPath,
          });
        } else importAliases[localName] = originalName;
      }
    },
  });
  return {
    importAliases,
    translationComponentPaths,
  };
}

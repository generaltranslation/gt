import traverseModule from '@babel/traverse';
import { NodePath } from '@babel/traverse';
import {
  TRANSLATION_COMPONENT,
  INTERNAL_TRANSLATION_COMPONENT,
} from '../../jsx/utils/constants.js';
import { GTLibrary, isGTImportSource } from '../../../types/libraries.js';
import { resolveGtExportFromBinding } from './jsxParsing/resolveJsxTag.js';
import * as t from '@babel/types';

// Handle CommonJS/ESM interop
const traverse = traverseModule.default || traverseModule;

function isGtImport(
  node: t.Node,
  pkgs: readonly GTLibrary[]
): node is t.ImportDeclaration {
  return (
    t.isImportDeclaration(node) && isGTImportSource(node.source.value, pkgs)
  );
}

function isGtRequire(
  node: t.Node,
  pkgs: readonly GTLibrary[]
): node is t.VariableDeclarator {
  if (!t.isVariableDeclarator(node)) return false;
  const { init } = node;
  const call =
    t.isMemberExpression(init) && !init.computed ? init.object : init;
  return (
    t.isCallExpression(call) &&
    t.isIdentifier(call.callee, { name: 'require' }) &&
    call.arguments.length === 1 &&
    isGtLoad(call, pkgs)
  );
}

/**
 * Whether a node loads or re-exports a GT package without an import
 * declaration: `export ... from`, `require()` or `import()`. Besides the
 * require() above, extractMessageTrees reads these to warn about a message
 * helper it cannot follow.
 */
function isGtLoad(node: t.Node, pkgs: readonly GTLibrary[]): boolean {
  if (t.isExportNamedDeclaration(node) || t.isExportAllDeclaration(node)) {
    return !!node.source && isGTImportSource(node.source.value, pkgs);
  }
  if (!t.isCallExpression(node)) return false;
  const [source] = node.arguments;
  return (
    (t.isImport(node.callee) ||
      t.isIdentifier(node.callee, { name: 'require' })) &&
    t.isStringLiteral(source) &&
    isGTImportSource(source.value, pkgs)
  );
}

/**
 * Text check before parsing: false only for a file where
 * hasTranslationEntryPoints finds nothing either. Every entry point names a
 * GT package in a string, which is spelled out in the text unless the string
 * has an escape, so a file with a backslash is left to the parsed check.
 */
export function mayHaveTranslationEntryPoints(
  code: string,
  pkgs: readonly GTLibrary[]
): boolean {
  return pkgs.some((pkg) => code.includes(pkg)) || code.includes('\\');
}

function someNode(node: t.Node, test: (node: t.Node) => boolean): boolean {
  if (test(node)) return true;
  const children = node as unknown as Record<
    string,
    t.Node | (t.Node | null)[] | null | undefined
  >;
  for (const key of t.VISITOR_KEYS[node.type] ?? []) {
    const child = children[key];
    if (Array.isArray(child)) {
      for (const item of child) {
        if (item && someNode(item, test)) return true;
      }
    } else if (child && someNode(child, test)) {
      return true;
    }
  }
  return false;
}

/**
 * Whether the scan could find anything in this file, decided without building
 * paths or scopes. A message, a `<T>` and every warning about them start at a
 * node that names a GT package: the scan follows a tag or a component from
 * its import, and reads no global tag.
 */
export function hasTranslationEntryPoints(
  ast: t.Node,
  pkgs: readonly GTLibrary[]
): boolean {
  return someNode(
    ast,
    (node) => isGtImport(node, pkgs) || isGtLoad(node, pkgs)
  );
}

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

  function recordNamespace(path: NodePath, localName: string) {
    translationComponentPaths.push({
      localName,
      originalName: TRANSLATION_COMPONENT,
      path,
    });
  }

  function recordBinding(path: NodePath, localName: string) {
    const binding = path.scope.getBinding(localName);
    const originalName =
      binding && resolveGtExportFromBinding(binding, localName);
    if (!originalName) return;
    if (
      originalName === TRANSLATION_COMPONENT ||
      originalName === INTERNAL_TRANSLATION_COMPONENT
    ) {
      translationComponentPaths.push({ localName, originalName, path });
    } else {
      importAliases[localName] = originalName;
    }
  }

  traverse(ast, {
    ImportDeclaration(path) {
      if (!isGtImport(path.node, pkgs)) return;
      for (const specifier of path.node.specifiers) {
        if (t.isImportSpecifier(specifier)) {
          recordBinding(path, specifier.local.name);
        } else if (
          t.isImportNamespaceSpecifier(specifier) &&
          path.node.importKind !== 'type'
        ) {
          recordNamespace(path, specifier.local.name);
        }
      }
    },
    VariableDeclarator(path) {
      if (!isGtRequire(path.node, pkgs)) return;
      const { id, init } = path.node;
      if (t.isIdentifier(id) && t.isCallExpression(init)) {
        if (!path.scope.getBinding('require')) {
          recordNamespace(path, id.name);
        }
        return;
      }
      for (const localName of Object.keys(
        t.getBindingIdentifiers(path.node.id)
      )) {
        recordBinding(path, localName);
      }
    },
  });
  return {
    importAliases,
    translationComponentPaths,
  };
}

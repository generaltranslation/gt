import traverseModule from '@babel/traverse';
import { NodePath } from '@babel/traverse';
import {
  GT_TRANSLATION_FUNCS,
  INLINE_TRANSLATION_HOOK,
  INLINE_TRANSLATION_HOOK_ASYNC,
  INLINE_MESSAGE_HOOK,
  INLINE_MESSAGE_HOOK_ASYNC,
  MSG_REGISTRATION_FUNCTION,
  T_REGISTRATION_FUNCTION,
  TRANSLATION_COMPONENT,
  INTERNAL_TRANSLATION_COMPONENT,
  INTERNAL_VAR_COMPONENT,
  T_GLOBAL_REGISTRATION_FUNCTION,
  T_GLOBAL_REGISTRATION_FUNCTION_MARKER,
} from '../../jsx/utils/constants.js';
import { GTLibrary } from '../../../types/libraries.js';
import { extractImportName } from './parseAst.js';
import * as t from '@babel/types';

// Handle CommonJS/ESM interop
const traverse = traverseModule.default || traverseModule;

const GT_NAMESPACE_MEMBERS = GT_TRANSLATION_FUNCS.filter(
  (name) =>
    name !== TRANSLATION_COMPONENT &&
    name !== INTERNAL_TRANSLATION_COMPONENT &&
    name !== INTERNAL_VAR_COMPONENT
);

function isGtSource(source: string, pkgs: GTLibrary[]): boolean {
  return pkgs.some((pkg) => source.startsWith(pkg));
}

function isGtImport(
  node: t.Node,
  pkgs: GTLibrary[]
): node is t.ImportDeclaration {
  return t.isImportDeclaration(node) && isGtSource(node.source.value, pkgs);
}

function isGtRequire(
  node: t.Node,
  pkgs: GTLibrary[]
): node is t.VariableDeclarator {
  if (!t.isVariableDeclarator(node)) return false;
  const init = node.init;
  if (!t.isCallExpression(init)) return false;
  if (!t.isIdentifier(init.callee, { name: 'require' })) return false;
  const args = init.arguments;
  return (
    args.length === 1 &&
    t.isStringLiteral(args[0]) &&
    isGtSource(args[0].value, pkgs)
  );
}

function isGlobalTagCandidate(
  node: t.Node
): node is t.TaggedTemplateExpression {
  return (
    t.isTaggedTemplateExpression(node) &&
    t.isIdentifier(node.tag, { name: T_GLOBAL_REGISTRATION_FUNCTION })
  );
}

const GLOBAL_TAG_NAME = new RegExp(
  `(?<![\\w$])${T_GLOBAL_REGISTRATION_FUNCTION}(?![\\w$])`
);

/**
 * Text check before parsing: false only for a file that names no GT package
 * and, when global tags are extracted, never uses the global tag's name,
 * where hasTranslationEntryPoints finds nothing to extract either.
 */
export function mayHaveTranslationEntryPoints(
  code: string,
  pkgs: GTLibrary[],
  includeGlobalTag: boolean
): boolean {
  return (
    pkgs.some((pkg) => code.includes(pkg)) ||
    (includeGlobalTag && GLOBAL_TAG_NAME.test(code))
  );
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
 * Whether getPathsAndAliases could find anything in this file, decided by the
 * same node checks its visitor uses but without building paths or scopes.
 */
export function hasTranslationEntryPoints(
  ast: t.Node,
  pkgs: GTLibrary[]
): boolean {
  return someNode(
    ast,
    (node) =>
      isGtImport(node, pkgs) ||
      isGtRequire(node, pkgs) ||
      isGlobalTagCandidate(node)
  );
}

/**
 * Constructs tracking for gt related variables of interest
 * inlineTranslationPaths: these are string-related translation functions
 * translationComponentPaths: these are just <T> components
 * importAliases: any other GT related imports
 */
export function getPathsAndAliases(
  ast: t.Node,
  pkgs: GTLibrary[]
): {
  importAliases: Record<string, string>;
  inlineTranslationPaths: Array<{
    localName: string;
    path: NodePath;
    originalName: string;
  }>;
  translationComponentPaths: Array<{
    localName: string;
    path: NodePath;
    originalName: string;
  }>;
} {
  // First pass: collect imports and process translation functions
  const importAliases: Record<string, string> = {};
  const inlineTranslationPaths: Array<{
    localName: string;
    path: NodePath;
    originalName: string;
  }> = [];

  const translationComponentPaths: Array<{
    localName: string;
    path: NodePath;
    originalName: string;
  }> = [];

  traverse(ast, {
    // extract global t tagged template
    TaggedTemplateExpression(path) {
      if (
        isGlobalTagCandidate(path.node) &&
        !path.scope.hasBinding(T_GLOBAL_REGISTRATION_FUNCTION)
      ) {
        inlineTranslationPaths.push({
          localName: T_GLOBAL_REGISTRATION_FUNCTION,
          path: path.get('tag') as NodePath,
          originalName: T_GLOBAL_REGISTRATION_FUNCTION_MARKER,
        });
      }
    },
    ImportDeclaration(path) {
      if (isGtImport(path.node, pkgs)) {
        const importName = extractImportName(
          path.node,
          pkgs,
          GT_TRANSLATION_FUNCS
        );
        for (const name of importName) {
          if (
            name.original === INLINE_TRANSLATION_HOOK ||
            name.original === INLINE_TRANSLATION_HOOK_ASYNC ||
            name.original === INLINE_MESSAGE_HOOK ||
            name.original === INLINE_MESSAGE_HOOK_ASYNC ||
            name.original === MSG_REGISTRATION_FUNCTION ||
            name.original === T_REGISTRATION_FUNCTION
          ) {
            inlineTranslationPaths.push({
              localName: name.local,
              path,
              originalName: name.original,
            });
          } else if (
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
        for (const specifier of path.node.specifiers) {
          if (!t.isImportNamespaceSpecifier(specifier)) continue;
          const namespace = specifier.local.name;
          translationComponentPaths.push({
            localName: `${namespace}.${TRANSLATION_COMPONENT}`,
            path,
            originalName: TRANSLATION_COMPONENT,
          });
          for (const name of GT_NAMESPACE_MEMBERS) {
            importAliases[`${namespace}.${name}`] = name;
          }
        }
      }
    },
    VariableDeclarator(path) {
      if (isGtRequire(path.node, pkgs)) {
        const parentPath = path.parentPath;
        if (parentPath.isVariableDeclaration()) {
          const importName = extractImportName(
            parentPath.node,
            pkgs,
            GT_TRANSLATION_FUNCS
          );
          for (const name of importName) {
            if (
              name.original === INLINE_TRANSLATION_HOOK ||
              name.original === INLINE_TRANSLATION_HOOK_ASYNC ||
              name.original === INLINE_MESSAGE_HOOK ||
              name.original === INLINE_MESSAGE_HOOK_ASYNC
            ) {
              inlineTranslationPaths.push({
                localName: name.local,
                path: parentPath,
                originalName: name.original,
              });
            } else if (
              name.original === TRANSLATION_COMPONENT ||
              name.original === INTERNAL_TRANSLATION_COMPONENT
            ) {
              translationComponentPaths.push({
                localName: name.local,
                path: parentPath,
                originalName: name.original,
              });
            } else {
              importAliases[name.local] = name.original;
            }
          }
        }
      }
    },
  });
  return {
    importAliases,
    inlineTranslationPaths,
    translationComponentPaths,
  };
}

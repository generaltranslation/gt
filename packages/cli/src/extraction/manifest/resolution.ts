import { lstatSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import traverseModule, { type NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  resolveImportTarget,
  type ResolutionMemo,
} from '../../react/jsx/utils/resolveImportPath.js';
import {
  TRANSLATION_COMPONENT,
  INLINE_TRANSLATION_HOOK,
  INLINE_TRANSLATION_HOOK_ASYNC,
} from '../../react/jsx/utils/constants.js';
import { getImportedName } from '../../react/jsx/utils/stringParsing/extractMessageTrees/imports.js';
import { GT_LIBRARIES, isGTImportSource } from '../../types/libraries.js';
import type { ParsingConfigOptions } from '../../types/parsing.js';
import { createPackageAliases } from './packageAliases.js';
import { createReexports } from './reexports.js';
import type { Diagnostic, SiteResult } from './types.js';

const traverse = traverseModule.default || traverseModule;
const readerTags = new Set(['t', 'msg', 'tx']);

function member(node: t.Node) {
  if (
    t.isMemberExpression(node) &&
    !node.computed &&
    t.isIdentifier(node.property)
  ) {
    return node.property.name;
  }
}

function importedModule(node: t.Node) {
  if (
    t.isCallExpression(node) &&
    t.isImport(node.callee) &&
    node.arguments.length === 1
  )
    return node.arguments[0];
}

function thenSource(node: t.Node) {
  if (
    t.isCallExpression(node) &&
    node.arguments.length === 1 &&
    t.isMemberExpression(node.callee) &&
    member(node.callee) === 'then'
  ) {
    return importedModule(node.callee.object);
  }
}

/** Resolve a named helper on an awaited module or a destructured import().then callback. */
function helper(path: NodePath<t.CallExpression>) {
  const callee = path.get('callee');
  if (callee.isMemberExpression() && t.isAwaitExpression(callee.node.object)) {
    return {
      source: importedModule(callee.node.object.argument),
      name: member(callee.node),
    };
  }
  const selector = callee.isAwaitExpression()
    ? callee.get('argument')
    : undefined;
  const callback = selector?.isCallExpression()
    ? selector.get('arguments')[0]
    : undefined;
  const ref = callback?.isArrowFunctionExpression()
    ? callback.get('body')
    : callee;
  if (!ref.isIdentifier()) return;
  const binding = ref.scope.getBinding(ref.node.name);
  if (!binding?.constant || !binding.path.isObjectPattern()) return;
  const fn = binding.path.parentPath;
  if (
    !fn.isFunction() ||
    fn.node.params[0] !== binding.path.node ||
    !fn.parentPath.isCallExpression() ||
    fn.parentPath.node.arguments[0] !== fn.node ||
    (selector &&
      (fn.parentPath.node !== selector.node ||
        fn.node.params.length !== 1 ||
        binding.path.node.properties.length !== 1))
  )
    return;
  const source = thenSource(fn.parentPath.node);
  if (!source) return;
  for (const property of binding.path.node.properties) {
    if (
      t.isObjectProperty(property) &&
      !property.computed &&
      t.isIdentifier(property.key) &&
      property.value === binding.identifier
    ) {
      return { source, name: property.key.name };
    }
  }
}

// A bundler's relative wildcard has one possible module only in this restricted directory shape.
function singleModule(file: string, source: t.Node, files: Set<string>) {
  if (t.isStringLiteral(source)) return source.value;
  if (
    !t.isTemplateLiteral(source) ||
    source.expressions.length !== 1 ||
    !t.isIdentifier(source.expressions[0])
  )
    return;
  const prefix = source.quasis[0]?.value.cooked;
  const suffix = source.quasis[1]?.value.cooked;
  if (
    !prefix ||
    !/^\.\/[\w-]+\/$/.test(prefix) ||
    !suffix ||
    !/^\.[cm]?[jt]sx?$/.test(suffix)
  )
    return;
  const dir = resolve(dirname(file), prefix);
  try {
    if (!lstatSync(dir).isDirectory()) return;
    const entries = readdirSync(dir, { withFileTypes: true });
    if (entries.some((entry) => !entry.isFile())) return;
    const matches = entries.filter((entry) => entry.name.endsWith(suffix));
    const [match] = matches;
    if (matches.length === 1 && match && files.has(join(dir, match.name))) {
      return prefix + match.name;
    }
  } catch {
    // Leave the reference intact so the canonical scanner reports the untracked tag.
  }
}

export function createResolution(
  files: readonly string[],
  options: ParsingConfigOptions
) {
  const selected = new Set(files);
  const cache = new Map<string, string | null>();
  const memo: ResolutionMemo = { configs: new Map() };
  function target(file: string, source: string) {
    if (selected.has(source)) return source;
    const resolved = resolveImportTarget(file, source, options, cache, memo);
    if (resolved && selected.has(resolved)) return resolved;
  }
  const packageSource = createPackageAliases((file, source) =>
    resolveImportTarget(file, source, options, cache, memo)
  );
  const normalizeImports = createReexports(target, packageSource);
  const candidates = new Map<string, Diagnostic[]>();

  function normalize(file: string, ast: t.File): Diagnostic[] {
    const diagnostics: Diagnostic[] = [];
    for (const node of ast.program.body) {
      if (
        (t.isImportDeclaration(node) ||
          t.isExportNamedDeclaration(node) ||
          t.isExportAllDeclaration(node)) &&
        node.source
      ) {
        node.source.value = packageSource(file, node.source.value, diagnostics);
      }
    }
    normalizeImports(file, ast);
    const imports: t.ImportDeclaration[] = [];
    const possible: Diagnostic[] = [];
    candidates.set(file, possible);
    function candidate(node: t.Node) {
      if (node.start == null || node.end == null) return;
      possible.push({
        code: 'unresolved-reader',
        start: node.start,
        end: node.end,
        message: createDiagnosticMessage({
          whatHappened:
            'Could not verify the translation binding for this expression',
        }),
      });
    }
    traverse(ast, {
      ImportDeclaration(path) {
        const { source, specifiers, importKind } = path.node;
        if (
          importKind === 'type' ||
          isGTImportSource(source.value, GT_LIBRARIES)
        )
          return;
        for (const specifier of specifiers) {
          if (
            !t.isImportSpecifier(specifier) ||
            specifier.importKind === 'type'
          )
            continue;
          const name = getImportedName(specifier);
          if (
            name !== INLINE_TRANSLATION_HOOK &&
            name !== INLINE_TRANSLATION_HOOK_ASYNC
          )
            continue;
          diagnostics.push({
            code: 'unresolved-import',
            start: specifier.start ?? undefined,
            end: specifier.end ?? undefined,
            message: createDiagnosticMessage({
              whatHappened: 'Could not verify the translation hook import',
              details: source.value,
              fix: 'Include the module and its re-exports in the source paths',
            }),
          });
        }
      },
      CallExpression(path) {
        if (!path.node.arguments.length) return;
        const {
          callee,
          arguments: [first],
        } = path.node;
        if (
          t.isImport(callee) ||
          (t.isIdentifier(callee, { name: 'require' }) &&
            !path.scope.hasBinding('require'))
        ) {
          const value = t.isStringLiteral(first)
            ? first.value
            : t.isTemplateLiteral(first) && !first.expressions.length
              ? first.quasis[0]?.value.cooked
              : undefined;
          const source =
            value != null
              ? packageSource(file, value, diagnostics)
              : first && t.isImport(callee)
                ? singleModule(file, first, selected)
                : undefined;
          if (source !== undefined && value != null)
            path.node.arguments[0] = t.stringLiteral(source);
          if (source !== undefined)
            normalizeImports.markOpaque(file, source, path.node);
          if (t.isImport(callee)) {
            const parent = path.parentPath.isAwaitExpression()
              ? path.parentPath.parentPath
              : path.parentPath;
            const destructuresT =
              parent.isVariableDeclarator() &&
              t.isObjectPattern(parent.node.id) &&
              parent.node.id.properties.some(
                (property) =>
                  t.isObjectProperty(property) &&
                  (t.isIdentifier(property.key, {
                    name: TRANSLATION_COMPONENT,
                  }) ||
                    t.isStringLiteral(property.key, {
                      value: TRANSLATION_COMPONENT,
                    }))
              );
            if (
              (source !== undefined &&
                isGTImportSource(source, GT_LIBRARIES)) ||
              (source === undefined && destructuresT)
            ) {
              diagnostics.push({
                code: 'unresolved-consumer',
                start: path.node.start ?? undefined,
                end: path.node.end ?? undefined,
                message: createDiagnosticMessage({
                  whatHappened:
                    'Could not verify translation readers from a dynamic import',
                  fix: 'Use a static import for GT bindings',
                }),
              });
            }
          } else if (source === undefined) {
            diagnostics.push({
              code: 'unresolved-module',
              start: path.node.start ?? undefined,
              end: path.node.end ?? undefined,
              message: createDiagnosticMessage({
                whatHappened:
                  'A computed require could load translation readers',
                fix: 'Use a literal module name',
              }),
            });
          }
          return;
        }
        const entry = helper(path);
        if (!entry?.name || !entry.source) return;
        const source = singleModule(file, entry.source, selected);
        if (!source || !target(file, source)) return;
        const local = path.scope.generateUidIdentifier(entry.name);
        imports.push(
          t.importDeclaration(
            [t.importSpecifier(local, t.identifier(entry.name))],
            t.stringLiteral(source)
          )
        );
        path.node.callee = t.identifier(local.name);
      },
      TaggedTemplateExpression(path) {
        const tag = path.node.tag;
        let ref: t.Node = t.isCallExpression(tag) ? tag.callee : tag;
        while (
          t.isTSAsExpression(ref) ||
          t.isTSNonNullExpression(ref) ||
          t.isTSSatisfiesExpression(ref) ||
          t.isTSTypeAssertion(ref)
        )
          ref = ref.expression;
        const name = t.isIdentifier(ref) ? ref.name : member(ref);
        if (!name) return;
        const binding = t.isIdentifier(ref)
          ? path.scope.getBinding(name)
          : undefined;
        const specifier = binding?.path;
        if (
          specifier?.isImportSpecifier() &&
          specifier.parentPath.isImportDeclaration()
        ) {
          const imported = getImportedName(specifier.node);
          if (
            imported === 'part' &&
            isGTImportSource(
              specifier.parentPath.node.source.value,
              GT_LIBRARIES
            )
          )
            return;
          if (readerTags.has(imported)) return candidate(path.node);
        }
        // A renamed or external factory can return a translator without leaving any GT spelling in this file.
        if (
          binding?.kind === 'param' ||
          readerTags.has(name) ||
          specifier?.isVariableDeclarator()
        )
          candidate(path.node);
      },
      JSXElement(path) {
        const name = path.node.openingElement.name;
        if (
          t.isJSXIdentifier(name, { name: 'T' }) ||
          (t.isJSXMemberExpression(name) && name.property.name === 'T')
        )
          candidate(path.node);
      },
    });
    if (imports.length) {
      ast.program.body.push(...imports);
      // Scopes built above do not yet include the synthetic imports.
      traverse.cache.clear();
    }
    return diagnostics;
  }

  normalize.helperImports = (file: string, ast: t.File) => {
    for (const node of ast.program.body) {
      if (t.isImportDeclaration(node))
        node.source.value = packageSource(file, node.source.value);
    }
    // Helper programs retain export syntax that the primary scan already classified.
    normalizeImports.bindings(file, ast, false);
  };

  normalize.finish = (results: Map<string, SiteResult>) => {
    normalizeImports.finish(results);
    for (const [file, possible] of candidates) {
      const result = results.get(file);
      if (!result) continue;
      const known = new Set(result.sites.map((site) => site.start));
      for (const diagnostic of possible) {
        if (diagnostic.start !== undefined && !known.has(diagnostic.start)) {
          result.diagnostics.push(diagnostic);
        }
      }
    }
  };
  return normalize;
}

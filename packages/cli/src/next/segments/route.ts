import path from 'node:path';
import traverseModule, { type NodePath } from '@babel/traverse';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { getSourceParserPlugins } from '../../react/jsx/utils/sourceParserPlugins.js';

const traverse = traverseModule.default || traverseModule;

export function routeId(file: string) {
  return path.relative(process.cwd(), file).split(path.sep).join('/');
}

export function parseModule(file: string, source: string) {
  try {
    return parse(source, {
      sourceType: 'unambiguous',
      sourceFilename: file,
      attachComment: false,
      plugins: getSourceParserPlugins(file),
    });
  } catch (cause) {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt',
        severity: 'Error',
        whatHappened: `Cannot parse ${routeId(file)} for GTSegment extraction`,
        details: cause instanceof Error ? cause.message : undefined,
      }),
      { cause }
    );
  }
}

function outerReturn({ node, scope }: NodePath<t.Program>) {
  const { body, directives } = node;
  if (directives.some((d) => d.value.value === 'use client')) return;
  let entry: t.Node | null | undefined = body.find((stmt) =>
    t.isExportDefaultDeclaration(stmt)
  )?.declaration;
  if (t.isIdentifier(entry)) {
    const binding = scope.getBinding(entry.name);
    if (!binding?.constant) return;
    const declaration = binding.path.node;
    if (t.isFunctionDeclaration(declaration)) entry = declaration;
    else if (
      binding.kind === 'const' &&
      t.isVariableDeclarator(declaration) &&
      t.isIdentifier(declaration.id)
    )
      entry = declaration.init;
  }
  if (
    !t.isFunctionDeclaration(entry) &&
    !t.isArrowFunctionExpression(entry) &&
    !t.isFunctionExpression(entry)
  )
    return;
  let result: t.Node | null | undefined = entry.body;
  if (t.isBlockStatement(result)) {
    const last = result.body.at(-1);
    if (!t.isReturnStatement(last)) return;
    let conditional = false;
    t.traverseFast(result, (node) => {
      if (t.isFunction(node)) return t.traverseFast.skip;
      if (t.isReturnStatement(node) && node !== last) conditional = true;
    });
    if (conditional) return;
    result = last.argument;
  }
  if (t.isJSXElement(result)) return result.openingElement;
}

/** Only the outer return of a server entry can provide translations to the whole route. */
export function routeScope(ast: t.File, onUnsupported?: () => void) {
  let outer: t.JSXOpeningElement | undefined;
  let scope: t.JSXAttribute['value'];
  let marked = false;
  traverse(ast, {
    Program(path) {
      outer = outerReturn(path);
      if (!outer && !onUnsupported) path.stop();
    },
    JSXAttribute(path) {
      const { name: prop, value } = path.node;
      if (
        !t.isJSXIdentifier(prop, { name: 'experimentalScope' }) ||
        !t.isStringLiteral(
          t.isJSXExpressionContainer(value) ? value.expression : value,
          { value: 'route' }
        )
      )
        return;
      const opening = path.parentPath.node;
      if (!t.isJSXOpeningElement(opening)) return;
      const { name, attributes } = opening;
      if (!t.isJSXIdentifier(name) || /^[a-z]/.test(name.name)) return;
      const binding = path.scope.getBinding(name.name)?.path;
      if (
        !binding?.isImportSpecifier() ||
        !t.isIdentifier(binding.node.imported, { name: 'GTSegment' }) ||
        binding.node.importKind === 'type' ||
        !binding.parentPath.isImportDeclaration() ||
        binding.parentPath.node.importKind === 'type' ||
        binding.parentPath.node.source.value !== 'gt-next'
      )
        return;
      marked = true;
      if (
        opening !== outer ||
        !attributes.every(
          (a) =>
            a === path.node || (t.isJSXAttribute(a) && a.name.name === 'key')
        )
      )
        return;
      scope = value;
      path.stop();
    },
  });
  if (marked && !scope) onUnsupported?.();
  return scope;
}

export function bindRoute(
  file: string,
  source: string,
  warn?: (message: string) => void
) {
  const unsupported = () =>
    warn?.(
      createDiagnosticMessage({
        whatHappened: `GTSegment in ${file} inherits translations from a layout or the root`,
        fix: 'Return the segment directly and unconditionally from a server page or nested layout',
      })
    );
  const attr = routeScope(parseModule(file, source), unsupported);
  if (!attr) return source;
  if (/^(?:src\/)?app\/layout\.[jt]sx?$/.test(file)) {
    unsupported();
    return source;
  }
  return (
    source.slice(0, attr.start!) +
    '{' +
    JSON.stringify(file) +
    '}' +
    source.slice(attr.end!)
  );
}

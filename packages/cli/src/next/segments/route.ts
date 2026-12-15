import path from 'node:path';
import traverseModule from '@babel/traverse';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { getSourceParserPlugins } from '../../react/jsx/utils/sourceParserPlugins.js';

const traverse = traverseModule.default || traverseModule;

export function routeId(file: string) {
  return path.relative(process.cwd(), file).split(path.sep).join('/');
}

export function parseModule(file: string, source: string) {
  return parse(source, {
    sourceType: 'unambiguous',
    sourceFilename: file,
    attachComment: false,
    plugins: getSourceParserPlugins(file),
  });
}

/** Only the outer return of a server entry can provide translations to the whole route. */
export function routeScope(ast: t.File) {
  const { body, directives } = ast.program;
  if (directives.some((d) => d.value.value === 'use client')) return;
  const entry = body.find((stmt) =>
    t.isExportDefaultDeclaration(stmt)
  )?.declaration;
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
  if (!t.isJSXElement(result)) return;
  const { name, attributes } = result.openingElement;
  if (!t.isJSXIdentifier(name) || /^[a-z]/.test(name.name)) return;
  let imported = false;
  traverse(ast, {
    JSXElement(path) {
      if (path.node !== result) return;
      const binding = path.scope.getBinding(name.name)?.path;
      imported =
        !!binding?.isImportSpecifier() &&
        t.isIdentifier(binding.node.imported, { name: 'GTSegment' }) &&
        binding.node.importKind !== 'type' &&
        binding.parentPath.isImportDeclaration() &&
        binding.parentPath.node.importKind !== 'type' &&
        binding.parentPath.node.source.value === 'gt-next';
      path.stop();
    },
  });
  if (!imported) return;
  const props = attributes.filter(
    (a) => !t.isJSXAttribute(a) || a.name.name !== 'key'
  );
  const attr = props[0];
  if (
    props.length === 1 &&
    t.isJSXAttribute(attr) &&
    attr.name.name === 'experimentalScope' &&
    t.isStringLiteral(attr.value, { value: 'route' })
  )
    return attr.value;
}

export function bindRoute(file: string, source: string) {
  const attr = routeScope(parseModule(file, source));
  if (!attr) return source;
  return (
    source.slice(0, attr.start!) +
    '{' +
    JSON.stringify(file) +
    '}' +
    source.slice(attr.end!)
  );
}

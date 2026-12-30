import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import * as t from '@babel/types';
import { createGtNextPluginDiagnostic } from '../../errors/diagnostics';
import { digest } from '../evidence/manifest';
import { fail } from '../evidence/scope';
import type { discoverSegments } from './segments';

// Node exposes Babel's CommonJS default on the module object.
const traverse = (
  'default' in traverseModule ? traverseModule.default : traverseModule
) as typeof traverseModule;

export function segmentToken(id: string) {
  return 'GTS1_' + digest(id).slice(0, 24);
}

function specialDirective(directives: t.Directive[]) {
  return directives.some(
    ({ value }) =>
      value.value.startsWith('use cache') ||
      value.value === 'use server' ||
      value.value === 'use client'
  );
}

// Wrap the result so Next still sees the original component, directives and route exports.
export function injectSegment(
  source: string,
  file: string,
  pageExtensions: string[] | undefined
) {
  if (
    !/^(?:src\/)?app\/(?:[^/]+\/)*(?:page|layout)\.[jt]sx?$/.test(file) ||
    file.includes('/_')
  )
    return source;
  const dot = file.lastIndexOf('.');
  const id = file.slice(0, dot),
    extension = file.slice(dot + 1);
  if (id === 'app/layout' || id === 'src/app/layout') return source;
  if (pageExtensions && !pageExtensions.includes(extension)) return source;
  const ast = parse(source, {
    sourceType: 'module',
    plugins: [
      'typescript',
      'decorators-legacy',
      'decoratorAutoAccessors',
      ...(extension === 'ts' ? [] : ['jsx' as const]),
    ],
  });
  const { body, directives } = ast.program;
  // A generated child segment would take precedence over a hand-authored translation override.
  if (
    id.endsWith('/layout') &&
    body.some(
      (node) =>
        t.isImportDeclaration(node) &&
        node.importKind !== 'type' &&
        ['gt-next', 'gt-react'].includes(node.source.value) &&
        node.specifiers.some(
          (s) =>
            t.isImportSpecifier(s) &&
            s.importKind !== 'type' &&
            t.isIdentifier(s.imported, { name: 'GTSegment' })
        )
    )
  ) {
    throw new Error(
      createGtNextPluginDiagnostic({
        severity: 'Error',
        whatHappened:
          'Automatic segments cannot preserve custom translation overrides in a layout',
        details: file,
        fix: 'Disable autoInject or use the experimental GTSegment with a route ID instead of a translations prop',
      })
    );
  }
  if (
    specialDirective(directives) ||
    body.some(
      (n) =>
        t.isImportDeclaration(n) &&
        n.source.value === 'gt-next/experimental/chunks'
    )
  )
    return source;
  const ranges: t.Expression[] = [];
  const names = new Set<string>();
  traverse(ast, {
    Identifier({ node, scope, parent }) {
      // Babel omits TypeScript enum and namespace bindings from its lexical scope.
      if (
        node.name !== 'globalThis' ||
        scope.getBinding(node.name) ||
        t.isTSEnumDeclaration(parent) ||
        t.isTSModuleDeclaration(parent)
      )
        names.add(node.name);
    },
    JSXIdentifier({ node }) {
      names.add(node.name);
    },
    ExportDefaultDeclaration(path) {
      const component = path.get('declaration');
      if (
        !component.isFunctionDeclaration() &&
        !component.isArrowFunctionExpression()
      )
        return;
      if (component.node.generator) return;
      const block = component.node.body;
      if (!t.isBlockStatement(block)) {
        ranges.push(block);
        return;
      }
      if (specialDirective(block.directives)) return;
      component.traverse({
        Function(inner) {
          inner.skip();
        },
        ReturnStatement({ node }) {
          if (node.argument) ranges.push(node.argument);
        },
      });
    },
  });
  if (!ranges.length || names.has('globalThis')) return source;
  let name = '__gtRoute';
  while (names.has(name)) name += '_';
  const prefix = `(globalThis.${segmentToken(id)},${name}(${JSON.stringify(id)},(`;
  for (const expr of ranges.reverse()) {
    // Parsed expression offsets refer to the input after translation marker insertion.
    source =
      source.slice(0, expr.start!) +
      prefix +
      source.slice(expr.start!, expr.end!) +
      ')))' +
      source.slice(expr.end!);
  }
  return (
    source +
    `\nimport {renderSegment as ${name}} from 'gt-next/internal/_auto';\n`
  );
}

// Loader invocations are process-local and may be skipped on warm builds.
export function enrollInjected(
  dist: string,
  { entries, segments }: ReturnType<typeof discoverSegments>
) {
  const byToken = new Map(
    [...entries]
      .filter((id) => /\/(page|layout)$/.test(id))
      .map((id) => [segmentToken(id), id])
  );
  const emitted = new Set<string>();
  const server = join(dist, 'server');
  for (const file of readdirSync(server, {
    recursive: true,
    encoding: 'utf8',
  })) {
    if (!file.endsWith('.js') || !lstatSync(join(server, file)).isFile())
      continue;
    const code = readFileSync(join(server, file), 'utf8');
    for (const [, token] of code.matchAll(
      /\bglobalThis\.(GTS1_[a-f0-9]{24})\b/g
    )) {
      const id = token && byToken.get(token);
      if (!id) fail('Unrecognized automatic translation segment', file);
      emitted.add(id);
    }
  }
  // Preserve manifest order across filesystems and warm builds.
  for (const id of entries) if (emitted.has(id)) segments.add(id);
}

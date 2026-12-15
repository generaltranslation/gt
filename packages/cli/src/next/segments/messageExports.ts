import traverseModule from '@babel/traverse';
import * as t from '@babel/types';
import {
  GT_MESSAGE_HELPER_NAMES,
  isGTMessageImportSource,
} from 'generaltranslation/internal';
import { importedValue } from './imports.js';

const traverse = traverseModule.default || traverseModule;
const helpers = new Map<string, string>(
  [...GT_MESSAGE_HELPER_NAMES, 'useMessages', 'getMessages'].map((name) => [
    name,
    name,
  ])
);
export type MessageImports = Map<string, Map<string, string>>;

export function messageExports(ast: t.File, imports?: MessageImports) {
  const result = new Map<string, string>();
  if (
    !ast.program.body.some(
      (node) =>
        t.isExportAllDeclaration(node) ||
        t.isExportDefaultDeclaration(node) ||
        t.isExportNamedDeclaration(node)
    )
  )
    return result;
  // Explicit value exports shadow star exports in either declaration order.
  const explicit = new Set<string>();
  const from = (source: string) =>
    isGTMessageImportSource(source) ? helpers : imports?.get(source);
  const name = (node: t.Identifier | t.StringLiteral) =>
    t.isIdentifier(node) ? node.name : node.value;
  function record(exported: string, source?: string, imported?: string) {
    explicit.add(exported);
    result.delete(exported);
    const helper = source && imported && from(source)?.get(imported);
    if (helper) result.set(exported, helper);
  }
  traverse(ast, {
    ExportAllDeclaration({ node }) {
      if (node.exportKind === 'type') return;
      for (const [key, helper] of from(node.source.value) ?? []) {
        if (key !== 'default' && !explicit.has(key)) result.set(key, helper);
      }
    },
    ExportDefaultDeclaration(path) {
      const value = importedValue(path.get('declaration'));
      record('default', value?.source, value?.name);
    },
    ExportNamedDeclaration(path) {
      if (path.node.exportKind === 'type') return;
      const declaration = path.get('declaration');
      if (declaration.node) {
        for (const key of Object.keys(
          t.getOuterBindingIdentifiers(declaration.node)
        ))
          record(key);
      }
      if (declaration.isVariableDeclaration()) {
        for (const item of declaration.get('declarations')) {
          const id = item.get('id');
          if (!id.isIdentifier()) continue;
          const ref = importedValue(id);
          record(id.node.name, ref?.source, ref?.name);
        }
      }
      for (const spec of path.get('specifiers')) {
        if (!spec.isExportSpecifier() || spec.node.exportKind === 'type')
          continue;
        const exported = name(spec.node.exported);
        if (path.node.source)
          record(exported, path.node.source.value, name(spec.node.local));
        else {
          const ref = importedValue(spec.get('local'));
          record(exported, ref?.source, ref?.name);
        }
      }
    },
  });
  return result;
}

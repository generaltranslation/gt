import traverseModule, { type NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import {
  GT_MESSAGE_HELPER_NAMES,
  isGTMessageImportSource,
} from 'generaltranslation/internal';
import { commonJSExport, commonJSStar, isExportsObject } from './commonJS.js';
import {
  importedValue,
  stableValue,
  staticKey,
  type ImportedValue,
} from './imports.js';

const traverse = traverseModule.default || traverseModule;
const helpers = new Map<string, string>(
  [...GT_MESSAGE_HELPER_NAMES, 'useMessages', 'getMessages'].map((name) => [
    name,
    name,
  ])
);
export type MessageImports = Record<
  ImportedValue['kind'],
  Map<string, Map<string, string>>
>;

type ExportedValue = { imported?: ImportedValue; fn?: NodePath<t.Function> };

export function moduleExports(ast: t.File) {
  const named = new Map<string, ExportedValue>();
  const stars: ImportedValue[] = [];
  const defaults = new Map<string, ExportedValue>();
  const name = (node: t.Identifier | t.StringLiteral) =>
    t.isIdentifier(node) ? node.name : node.value;

  function record(exported: string, value: NodePath, entries = named) {
    const imported = importedValue(value);
    if (imported) {
      entries.set(exported, { imported });
      return;
    }
    const local = stableValue(value);
    const binding = local.isIdentifier()
      ? local.scope.getBinding(local.node.name)
      : undefined;
    const fn = binding?.constant ? binding.path : local;
    entries.set(exported, { fn: fn.isFunction() ? fn : undefined });
  }
  function objectMembers(value: NodePath, common: boolean) {
    const object = stableValue(value);
    if (!object.isObjectExpression()) return;
    for (const prop of object.get('properties')) {
      if (t.isSpreadElement(prop.node)) continue;
      const key = staticKey(prop.node.key, prop.node.computed);
      if (key === undefined) continue;
      const member = prop.isObjectProperty() ? prop.get('value') : prop;
      record(key, member, defaults);
      if (common) record(key, member);
    }
  }
  function commonJS(value: NodePath) {
    const key = commonJSExport(value);
    if (key !== undefined) record(key, value);
  }
  traverse(ast, {
    ExportAllDeclaration({ node }) {
      if (node.exportKind !== 'type')
        stars.push({ source: node.source.value, name: '*', kind: 'imports' });
    },
    ExportDefaultDeclaration(path) {
      record('default', path.get('declaration'));
      objectMembers(path.get('declaration'), false);
    },
    ExportNamedDeclaration(path) {
      if (path.node.exportKind === 'type') return;
      if (path.node.declaration) {
        for (const [key, id] of Object.entries(
          path.getOuterBindingIdentifierPaths()
        ))
          record(key, id);
      }
      for (const spec of path.get('specifiers')) {
        if (spec.isExportNamespaceSpecifier() && path.node.source) {
          named.set(name(spec.node.exported), {
            imported: {
              source: path.node.source.value,
              kind: 'imports',
              name: '*',
            },
          });
        }
        if (!spec.isExportSpecifier() || spec.node.exportKind === 'type')
          continue;
        const exported = name(spec.node.exported);
        if (path.node.source) {
          named.set(exported, {
            imported: {
              source: path.node.source.value,
              kind: 'imports',
              name: name(spec.node.local),
            },
          });
        } else record(exported, spec.get('local'));
      }
    },
    AssignmentExpression(path) {
      if (
        t.isMemberExpression(path.node.left) &&
        isExportsObject(path.node.left, path.scope)
      )
        objectMembers(path.get('right'), true);
      else commonJS(path.get('right'));
    },
    CallExpression(path) {
      const star = commonJSStar(path);
      if (star) stars.push(star);
    },
    ReturnStatement(path) {
      const value = path.get('argument');
      if (value.isExpression()) commonJS(value);
    },
    ArrowFunctionExpression(path) {
      if (path.parentPath.isObjectProperty()) commonJS(path.get('body'));
    },
  });
  return { named, stars, defaults };
}

export function messageExports(ast: t.File, imports?: MessageImports) {
  const result = new Map<string, string>();
  const { named, stars } = moduleExports(ast);
  const from = ({ kind, source }: ImportedValue) =>
    isGTMessageImportSource(source) ? helpers : imports?.[kind].get(source);
  for (const [key, { imported }] of named) {
    const helper = imported && from(imported)?.get(imported.name);
    if (helper) result.set(key, helper);
  }
  // Explicit value exports shadow star exports in either declaration order.
  for (const star of stars) {
    for (const [key, helper] of from(star) ?? []) {
      if (key !== 'default' && !named.has(key)) result.set(key, helper);
    }
  }
  return result;
}

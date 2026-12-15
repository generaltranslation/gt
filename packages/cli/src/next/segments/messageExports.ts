import traverseModule, { type NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import {
  GT_MESSAGE_HELPER_NAMES,
  isGTMessageImportSource,
} from 'generaltranslation/internal';
import { commonJSExport, commonJSStar, isExportsObject } from './commonJS.js';
import {
  exportName,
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

function localFunction(path: NodePath) {
  const value = stableValue(path);
  if (value.isFunction()) return value;
  if (!value.isIdentifier()) return;
  const binding = value.scope.getBinding(value.node.name);
  if (binding?.constant && binding.path.isFunction()) return binding.path;
}

function importedHelper(ref: ImportedValue, imports?: MessageImports) {
  if (isGTMessageImportSource(ref.source))
    return helpers.get(
      ref.name === 'default' && ref.member ? ref.member : ref.name
    );
  if (ref.member === undefined)
    return imports?.[ref.kind].get(ref.source)?.get(exportName(ref));
}

function returnedRenderer(
  fn: NodePath<t.Function>,
  imports?: MessageImports,
  seen = new Set<t.Node>()
): string | undefined {
  if (seen.has(fn.node)) return;
  seen.add(fn.node);
  let result: NodePath = fn.get('body');
  if (result.isBlockStatement()) {
    const last = result.get('body').at(-1);
    if (!last?.isReturnStatement()) return;
    const argument = last.get('argument');
    if (!argument.isExpression()) return;
    result = argument;
  }
  let value = stableValue(result);
  if (value.isAwaitExpression()) value = stableValue(value.get('argument'));
  if (!value.isCallExpression() && !value.isOptionalCallExpression()) return;
  const helper = messageHelper(value.get('callee') as NodePath, imports, seen);
  if (helper === 'useMessages' || helper === 'getMessages') return helper;
}

export function messageHelper(
  path: NodePath,
  imports?: MessageImports,
  seen?: Set<t.Node>
): string | undefined {
  const ref = importedValue(path);
  if (ref) return importedHelper(ref, imports);
  const fn = localFunction(path);
  if (fn) return returnedRenderer(fn, imports, seen);
}

type ExportedValue = {
  imported?: ImportedValue;
  fn?: NodePath<t.Function>;
  members?: Map<string, ExportedValue>;
};

export function moduleExports(ast: t.File) {
  const named = new Map<string, ExportedValue>();
  const stars: ImportedValue[] = [];
  const name = (node: t.Identifier | t.StringLiteral) =>
    t.isIdentifier(node) ? node.name : node.value;

  function valueOf(value: NodePath): ExportedValue {
    const imported = importedValue(value, true);
    if (imported) return { imported };
    const local = stableValue(value);
    if (
      local.isMemberExpression() &&
      isExportsObject(local.node.object, local.scope)
    ) {
      const key = staticKey(local.node.property, local.node.computed);
      if (key !== undefined) return named.get(key) ?? {};
    }
    return { fn: localFunction(local) };
  }

  function record(exported: string, value: NodePath) {
    const entry = valueOf(value);
    named.set(exported, entry);
    const object = stableValue(value);
    if (!object.isObjectExpression()) return entry;
    entry.members = new Map();
    for (const prop of object.get('properties')) {
      if (t.isSpreadElement(prop.node)) continue;
      const key = staticKey(prop.node.key, prop.node.computed);
      if (key === undefined) continue;
      const member = prop.isObjectProperty() ? prop.get('value') : prop;
      entry.members.set(key, valueOf(member));
    }
    return entry;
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
        isExportsObject(path.node.left, path.scope) &&
        path.node.operator === '='
      ) {
        const value = record('default', path.get('right'));
        for (const [key, member] of value.members ?? []) named.set(key, member);
        if (value.imported?.name === '*') stars.push(value.imported);
      } else commonJS(path.get('right'));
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
  return { named, stars };
}

export function messageExports(ast: t.File, imports?: MessageImports) {
  const result = new Map<string, string>();
  const { named, stars } = moduleExports(ast);
  const from = ({ kind, source }: ImportedValue) =>
    isGTMessageImportSource(source) ? helpers : imports?.[kind].get(source);
  for (const [key, { imported, fn }] of named) {
    const helper = imported
      ? importedHelper(imported, imports)
      : fn && returnedRenderer(fn, imports);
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

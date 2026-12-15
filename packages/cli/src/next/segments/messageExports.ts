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
  GT_MESSAGE_HELPER_NAMES.map((name) => [name, name])
);
export type MessageImports = Record<
  ImportedValue['kind'],
  Map<string, Map<string, string>>
> & { local?: Map<string, string> };

function sourceHelpers(
  { kind, source }: ImportedValue,
  imports?: MessageImports
) {
  return isGTMessageImportSource(source)
    ? helpers
    : imports?.[kind].get(source);
}

function localExport(path: NodePath): string | undefined {
  const value = stableValue(path);
  if (value.isSequenceExpression())
    return localExport(value.get('expressions').at(-1)!); // The last expression supplies the callee.
  if (
    value.isMemberExpression() &&
    isExportsObject(value.node.object, value.scope)
  )
    return staticKey(value.node.property, value.node.computed);
}

export function messageHelper(path: NodePath, imports?: MessageImports) {
  const ref = importedValue(path);
  if (ref) return sourceHelpers(ref, imports)?.get(ref.name);
  const key = imports?.local && localExport(path);
  if (key !== undefined) return imports?.local?.get(key);
}

type ExportedValue = { imported?: ImportedValue; fn?: boolean };

export function moduleExports(ast: t.File) {
  const named = new Map<string, ExportedValue>();
  const stars: ImportedValue[] = [];
  const name = (node: t.Identifier | t.StringLiteral) =>
    t.isIdentifier(node) ? node.name : node.value;

  function record(exported: string, value: NodePath) {
    const imported = importedValue(value);
    if (imported) {
      named.set(exported, { imported });
      return;
    }
    const local = localExport(value);
    if (local !== undefined) {
      named.set(exported, named.get(local) ?? {});
      return;
    }
    named.set(exported, { fn: value.resolve().isFunction() });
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
        const value = path.get('right');
        const object = stableValue(value);
        named.clear();
        record('default', value);
        const imported = importedValue(value);
        if (imported?.name === '*') stars.push(imported);
        if (object.isObjectExpression()) {
          for (const prop of object.get('properties')) {
            if (t.isSpreadElement(prop.node)) continue;
            const key = staticKey(prop.node.key, prop.node.computed);
            if (key !== undefined)
              record(key, prop.isObjectProperty() ? prop.get('value') : prop);
          }
        }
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
  for (const [key, { imported }] of named) {
    const helper =
      imported && sourceHelpers(imported, imports)?.get(imported.name);
    if (helper) result.set(key, helper);
  }
  // Explicit value exports shadow star exports in either declaration order.
  for (const star of stars) {
    for (const [key, helper] of sourceHelpers(star, imports) ?? []) {
      if (key !== 'default' && !named.has(key)) result.set(key, helper);
    }
  }
  return result;
}

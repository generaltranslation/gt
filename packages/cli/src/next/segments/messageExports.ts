import traverseModule, { type NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import {
  GT_MESSAGE_HELPER_NAMES,
  isGTMessageImportSource,
} from 'generaltranslation/internal';
import { commonJSExport, commonJSStar, isExportsObject } from './commonJS.js';
import {
  destructuredMember,
  exportName,
  selectMember,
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
> & { local?: Map<string, string> };

function localFunction(path: NodePath) {
  const value = stableValue(path);
  if (value.isFunction()) return value;
  if (!value.isIdentifier()) return;
  const binding = value.scope.getBinding(value.node.name);
  if (binding?.constant && binding.path.isFunction()) return binding.path;
}

function importedHelper(ref: ImportedValue, imports?: MessageImports) {
  if (ref.member !== undefined && ref.name !== 'default') return;
  const name = ref.member ?? exportName(ref);
  return isGTMessageImportSource(ref.source)
    ? helpers.get(name)
    : imports?.[ref.kind].get(ref.source)?.get(name);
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
  const { imported, localExport, fn } = rendererTarget(path);
  if (imported) return importedHelper(imported, imports);
  if (localExport !== undefined) return imports?.local?.get(localExport);
  if (fn) return returnedRenderer(fn, imports, seen);
}

type Callable = {
  fn?: NodePath<t.Function>;
  imported?: ImportedValue;
  localExport?: string;
};

/** JSX, compiled factory calls and exports must resolve the same component binding. */
export function rendererTarget(path: NodePath, member?: string): Callable {
  const seen = new Set<t.Node>();
  for (;;) {
    path = stableValue(path);
    if (seen.has(path.node)) return {};
    seen.add(path.node);
    if (path.isSequenceExpression()) {
      path = path.get('expressions').at(-1)!; // The last expression supplies the callee.
      continue;
    }
    const imported = importedValue(path, true);
    if (imported)
      return {
        imported:
          member === undefined ? imported : selectMember(imported, member),
      };
    if (member !== undefined) {
      if (isExportsObject(path.node, path.scope))
        return { localExport: member };
      if (!path.isObjectExpression()) return {};
      const prop = path
        .get('properties')
        .reverse()
        .find(
          ({ node }) =>
            !t.isSpreadElement(node) &&
            staticKey(node.key, node.computed) === member
        );
      if (!prop) return {};
      path = prop.isObjectProperty() ? prop.get('value') : prop;
      member = undefined;
      continue;
    }
    if (path.isMemberExpression() || path.isOptionalMemberExpression()) {
      member = staticKey(path.node.property, path.node.computed);
      if (member === undefined) return {};
      path = path.get('object') as NodePath;
      continue;
    }
    if (path.isIdentifier()) {
      const binding = path.scope.getBinding(path.node.name);
      const selected = binding && destructuredMember(binding);
      if (selected) {
        path = selected.object;
        member = selected.name;
        continue;
      }
    }
    if (path.isCallExpression()) {
      const wrapper = importedValue(path.get('callee'));
      const component = path.get('arguments')[0];
      if (
        wrapper?.source === 'react' &&
        (wrapper.name === 'memo' || wrapper.name === 'forwardRef') &&
        component
      ) {
        path = component;
        continue;
      }
    }
    return { fn: localFunction(path) };
  }
}

type ExportedValue = Callable & {
  members?: Map<string, ExportedValue>;
};

export function moduleExports(ast: t.File) {
  const named = new Map<string, ExportedValue>();
  const stars: ImportedValue[] = [];
  const name = (node: t.Identifier | t.StringLiteral) =>
    t.isIdentifier(node) ? node.name : node.value;

  function valueOf(value: NodePath): ExportedValue {
    const target = rendererTarget(value);
    return target.localExport === undefined
      ? target
      : (named.get(target.localExport) ?? {});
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
  let commonMembers = new Map<string, ExportedValue>();
  function commonJS(value: NodePath) {
    const key = commonJSExport(value);
    if (key !== undefined) commonMembers.set(key, record(key, value));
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
        // Replacing module.exports resets the properties, but later writes use the same object.
        const value = record('default', path.get('right'));
        for (const key of commonMembers.keys())
          if (key !== 'default') named.delete(key);
        value.members ??= new Map();
        commonMembers = value.members;
        for (const [key, member] of commonMembers) named.set(key, member);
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
  // A default import from a CommonJS module can read its named exports as properties.
  if (commonMembers.size && !named.has('default'))
    named.set('default', { members: commonMembers });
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

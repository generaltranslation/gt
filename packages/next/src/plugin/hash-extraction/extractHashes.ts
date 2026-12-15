import { parse } from '@babel/parser';
import traverseModule, { type Scope } from '@babel/traverse';
import * as t from '@babel/types';
import { isGTMessageImportSource } from 'generaltranslation/internal';

const traverse =
  'default' in traverseModule
    ? (traverseModule.default as typeof traverseModule)
    : traverseModule;

export type HashEntry = {
  hash: string;
  type: 'T_COMPONENT' | 'T_FUNCTION' | 'MSG_FUNCTION';
};

function text(node: t.Node | null | undefined) {
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node) && !node.expressions.length)
    return node.quasis[0]?.value.cooked;
}

function key(node: t.Node, computed: boolean) {
  return !computed && t.isIdentifier(node) ? node.name : text(node);
}

function receiver(node: t.Node) {
  return t.isSequenceExpression(node) ? node.expressions.at(-1) : node;
}

function callName(node: t.Node | undefined) {
  if (t.isIdentifier(node)) return node.name;
  if (t.isMemberExpression(node)) return key(node.property, node.computed);
}

function isImportedMember(target: t.MemberExpression, scope: Scope) {
  if (!t.isIdentifier(target.object)) return false;
  const path = scope.getBinding(target.object.name)?.path;
  if (!path?.isVariableDeclarator()) return false;
  const init = path.node.init;
  // A Turbopack ESM namespace is bound by the module factory's i(moduleId).
  return (
    t.isCallExpression(init) &&
    t.isMemberExpression(init.callee) &&
    callName(init.callee) === 'i' &&
    t.isNumericLiteral(init.arguments[0])
  );
}

function isMsg(callee: t.Node, scope: Scope) {
  const target = receiver(callee);
  if (t.isMemberExpression(target)) {
    const name = callName(target);
    // Turbopack detaches mangled imports as (0,ns.b)(…), while the SWC tag is a local or a prop.
    return (
      name === 'msg' ||
      (name !== 't' &&
        (t.isSequenceExpression(callee) || isImportedMember(target, scope)))
    );
  }
  if (!t.isIdentifier(target)) return false;
  const binding = scope.getBinding(target.name);
  if (!binding) return target.name === 'msg';
  const path = binding.path;
  if (path.isImportSpecifier() && path.parentPath.isImportDeclaration())
    return (
      isGTMessageImportSource(path.parentPath.node.source.value) &&
      key(path.node.imported, false) === 'msg'
    );
  if (!path.isVariableDeclarator() || !binding.constant) return false;
  const { id, init } = path.node;
  if (t.isObjectPattern(id)) {
    return id.properties.some(
      (prop) =>
        t.isObjectProperty(prop) &&
        prop.value === binding.identifier &&
        key(prop.key, prop.computed) === 'msg'
    );
  }
  if (t.isMemberExpression(init)) return isMsg(init, path.scope);
  return t.isIdentifier(init, { name: 'msg' });
}

function isJsxCall(node: t.CallExpression) {
  const name = callName(receiver(node.callee));
  if (
    name === 'jsx' ||
    name === 'jsxs' ||
    name === 'jsxDEV' ||
    name === 'createElement'
  )
    return true;
  const component = callName(node.arguments[0]);
  return component === 'T' || component === '_T';
}

/** Inspect only the call sites retained in the client chunk. */
export function extractHashes(source: string): HashEntry[] {
  if (!source.includes('_hash') || !/["'`][0-9a-f]{16}["'`]/.test(source))
    return [];

  const ast = parse(source, {
    sourceType: 'unambiguous',
    attachComment: false,
    plugins: ['jsx'],
  });
  const entries = new Map<string, HashEntry>();
  function add(value: t.Node | null | undefined, type: HashEntry['type']) {
    const hash = text(value);
    if (hash && /^[0-9a-f]{16}$/.test(hash))
      entries.set(hash + type, { hash, type });
  }

  traverse(ast, {
    JSXAttribute({ node }) {
      if (t.isJSXIdentifier(node.name, { name: '_hash' }))
        add(
          t.isJSXExpressionContainer(node.value)
            ? node.value.expression
            : node.value,
          'T_COMPONENT'
        );
    },
    CallExpression({ node, scope }) {
      const [options, props] = node.arguments;
      if (t.isObjectExpression(props) && isJsxCall(node)) {
        for (const prop of props.properties) {
          if (
            t.isObjectProperty(prop) &&
            key(prop.key, prop.computed) === '_hash'
          )
            add(prop.value, 'T_COMPONENT');
        }
      }
      if (!t.isObjectExpression(options)) return;
      let hash: t.Node | undefined;
      let isTag = false;
      for (const prop of options.properties) {
        if (!t.isObjectProperty(prop)) continue;
        const name = key(prop.key, prop.computed);
        if (name === '$_hash') hash = prop.value;
        if (name === '$_tree' || name === '$_t') isTag = true;
      }
      if (hash)
        add(
          hash,
          !isTag && isMsg(node.callee, scope) ? 'MSG_FUNCTION' : 'T_FUNCTION'
        );
    },
  });

  return [...entries.values()].sort(
    (a, b) => a.hash.localeCompare(b.hash) || a.type.localeCompare(b.type)
  );
}

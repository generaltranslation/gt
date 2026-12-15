import type { NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { hashSource } from 'generaltranslation/id';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import { importedValue, literalSpecifier } from './imports.js';

type Call = t.CallExpression | t.OptionalCallExpression;

export function messageHelper(path: NodePath) {
  const ref = importedValue(path);
  if (ref && isGTMessageImportSource(ref.source)) return ref.name;
}

function factory(path: NodePath) {
  const value = path.resolve();
  const call = value.isAwaitExpression() ? value.get('argument') : value;
  if (call.isCallExpression()) return call;
  if (call.isOptionalCallExpression()) return call;
}

function renderer(path: NodePath) {
  const init = factory(path);
  if (!init) return;
  const hook = messageHelper(init.get('callee') as NodePath);
  if (hook === 'useGT' || hook === 'getGT') return 't';
  if (hook === 'useMessages' || hook === 'getMessages') return 'm';
}

function precomputedHash(options: t.ObjectExpression) {
  let tree = false;
  let hash: string | undefined;
  for (const prop of options.properties) {
    if (!t.isObjectProperty(prop) || prop.computed) return;
    const key = t.isStringLiteral(prop.key)
      ? prop.key.value
      : t.isIdentifier(prop.key)
        ? prop.key.name
        : undefined;
    if (key === '$_tree') tree = true;
    if (key === '$_hash')
      hash = t.isStringLiteral(prop.value) ? prop.value.value : undefined;
  }
  if (tree) return hash;
}

export function messageCallHash(path: NodePath<Call>) {
  const [first] = path.node.arguments;
  if (t.isObjectExpression(first)) {
    const hash = precomputedHash(first);
    if (!hash) return;
    const callee = path.get('callee') as NodePath;
    if (renderer(callee) === 't' || messageHelper(callee) === 't') return hash;
    return;
  }
  if (
    !t.isStringLiteral(first) &&
    !t.isTemplateLiteral(first) &&
    !t.isIdentifier(first)
  )
    return;
  const text = literalSpecifier(
    t.isIdentifier(first)
      ? (path.get('arguments') as NodePath[])[0]?.resolve().node
      : first
  );
  if (!text) return;
  const callee = path.get('callee') as NodePath;
  // msg('text') and m('text') both use the literal as the entire message tree.
  if (
    (path.node.arguments.length === 1 && messageHelper(callee) === 'msg') ||
    renderer(callee) === 'm'
  )
    return hashSource({ source: text, dataFormat: 'MESSAGE_TREE' });
}

function templateArray(arg: t.Node | undefined) {
  // TypeScript caches the site as obj || (obj = __makeTemplateObject(cooked, raw)).
  if (
    t.isLogicalExpression(arg, { operator: '||' }) &&
    t.isIdentifier(arg.left) &&
    t.isAssignmentExpression(arg.right, { operator: '=' }) &&
    t.isIdentifier(arg.right.left, { name: arg.left.name })
  )
    arg = arg.right.right;
  if (!t.isCallExpression(arg)) return;
  const callee = arg.callee;
  if (
    !t.isIdentifier(callee, { name: '__makeTemplateObject' }) &&
    !(
      t.isMemberExpression(callee) &&
      t.isIdentifier(callee.property, { name: '__makeTemplateObject' })
    )
  )
    return;
  const [cooked, raw] = arg.arguments;
  if (
    !t.isArrayExpression(cooked) ||
    !t.isArrayExpression(raw) ||
    cooked.elements.length !== raw.elements.length
  )
    return;
  const quasis: t.TemplateElement[] = [];
  for (const [i, part] of cooked.elements.entries()) {
    const original = raw.elements[i];
    if (!t.isStringLiteral(part) || !t.isStringLiteral(original)) return;
    quasis.push({
      type: 'TemplateElement',
      value: { cooked: part.value, raw: original.value },
      tail: i === cooked.elements.length - 1,
    });
  }
  return quasis;
}

function directTag(path: NodePath) {
  const helper = messageHelper(path);
  return helper === 'msg' || helper === 't' || renderer(path) === 't';
}

function parameterTag(path: NodePath) {
  return (
    path.isIdentifier() &&
    path.scope.getBinding(path.node.name)?.kind === 'param'
  );
}

/** Restore the tagged expression only in the scanner's private syntax tree. */
export function compiledTemplate(path: NodePath<t.CallExpression>) {
  const { callee, arguments: args } = path.node;
  if (!t.isExpression(callee)) return;
  const quasis = templateArray(args[0]);
  if (!quasis || quasis.length !== args.length) return;
  const holes = args.slice(1);
  if (!holes.every((hole): hole is t.Expression => t.isExpression(hole)))
    return;
  const tag = path.get('callee');
  const configured = factory(tag);
  const base = configured?.get('callee') as NodePath | undefined;
  const options =
    base && (directTag(base) || parameterTag(base))
      ? configured?.node.arguments
      : undefined;
  const exact = !!options || directTag(tag);
  if (!exact && messageHelper(tag) !== 'part' && !parameterTag(tag)) return;
  const node = t.inherits(
    t.taggedTemplateExpression(callee, t.templateLiteral(quasis, holes)),
    path.node
  );
  return { node, options, exact };
}

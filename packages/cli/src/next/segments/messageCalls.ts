import type { Binding, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { hashSource } from 'generaltranslation/id';
import { sourceMsgOptions } from '../../react/jsx/utils/stringParsing/extractMessageTrees/parseHashMetadata.js';
import { messageHelper, type MessageImports } from './messageExports.js';
import { literalSpecifier, stableValue } from './imports.js';

type Call = t.CallExpression | t.OptionalCallExpression;

function factory(path: NodePath) {
  const value = stableValue(path);
  const call = value.isAwaitExpression() ? value.get('argument') : value;
  if (call.isCallExpression()) return call;
  if (call.isOptionalCallExpression()) return call;
}

function fromTranslationHook(path: NodePath, imports?: MessageImports) {
  const init = factory(path);
  if (!init) return;
  const hook = messageHelper(init.get('callee') as NodePath, imports);
  return hook === 'useGT' || hook === 'getGT';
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

export function messageCallHash(
  path: NodePath<Call>,
  imports?: MessageImports
) {
  const [first] = path.get('arguments') as NodePath[];
  if (!first) return;
  const callee = path.get('callee') as NodePath;
  const helper = messageHelper(callee, imports);
  if (helper === 'msg' && path.node.arguments.length === 1) {
    const text = literalSpecifier(stableValue(first).node);
    if (text)
      return {
        hash: hashSource({ source: text, dataFormat: 'MESSAGE_TREE' }),
        msg: true,
      };
  }
  if (
    first.isObjectExpression() &&
    (fromTranslationHook(callee, imports) || helper === 't')
  ) {
    const hash = precomputedHash(first.node);
    if (hash) return { hash, msg: false };
  }
}

export function msgTemplate(path: NodePath, imports?: MessageImports) {
  const configured = factory(path);
  const base = configured ? (configured.get('callee') as NodePath) : path;
  if (messageHelper(base, imports) === 'msg')
    return {
      options: configured && sourceMsgOptions(configured.node.arguments),
    };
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

function directTag(path: NodePath, imports?: MessageImports) {
  const helper = messageHelper(path, imports);
  return (
    helper === 'msg' || helper === 't' || fromTranslationHook(path, imports)
  );
}

// TypeScript compiles a default parameter to a single guarded write at the top of the function.
function isStableParameter(binding: Binding) {
  const [write] = binding.constantViolations;
  if (!write) return true;
  const fn = binding.scope.path;
  const name = binding.identifier.name;
  if (
    binding.constantViolations.length !== 1 ||
    !fn.isFunction() ||
    !write.isAssignmentExpression({ operator: '=' }) ||
    !t.isIdentifier(write.node.left, { name })
  )
    return false;
  const guard = write.findParent((path) => path.isIfStatement());
  if (
    !guard?.isIfStatement() ||
    guard.parent !== fn.node.body ||
    guard.node.alternate
  )
    return false;
  const { test, consequent } = guard.node;
  return (
    t.isBinaryExpression(test, { operator: '===' }) &&
    t.isIdentifier(test.left, { name }) &&
    t.isUnaryExpression(test.right, { operator: 'void' }) &&
    t.isNumericLiteral(test.right.argument, { value: 0 }) &&
    t.isBlockStatement(consequent) &&
    consequent.body.length === 1 &&
    write.parentPath.isExpressionStatement() &&
    write.parentPath.node === consequent.body[0]
  );
}

function parameterTag(path: NodePath) {
  const seen = new Set<Binding>();
  while (true) {
    const value = stableValue(path, seen);
    if (value.isIdentifier()) {
      const binding = value.scope.getBinding(value.node.name);
      if (binding?.kind === 'param' && isStableParameter(binding))
        return binding;
      return;
    }
    if (value.isMemberExpression()) path = value.get('object');
    else if (value.isOptionalMemberExpression()) path = value.get('object');
    // TypeScript emits a conditional that returns void 0 for a nullish receiver.
    else if (
      value.isConditionalExpression() &&
      t.isUnaryExpression(value.node.consequent, { operator: 'void' })
    )
      path = value.get('alternate');
    else return;
  }
}

/** Restore the tagged expression only in the scanner's private syntax tree. */
export function compiledTemplate(
  path: NodePath<t.CallExpression>,
  imports?: MessageImports
) {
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
  const parameter = parameterTag(base ?? tag);
  const options =
    base && (directTag(base, imports) || parameter)
      ? configured?.node.arguments
      : undefined;
  const exact = !!options || directTag(tag, imports);
  if (!exact && messageHelper(tag, imports) !== 'part' && !parameter) return;
  const node = t.inherits(
    t.taggedTemplateExpression(callee, t.templateLiteral(quasis, holes)),
    path.node
  );
  return { node, options, exact, parameter };
}

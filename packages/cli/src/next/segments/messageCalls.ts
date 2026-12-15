import type { Binding, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { hashSource } from 'generaltranslation/id';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import {
  createHelperFollower,
  followTagArgument,
  type HelperFollower,
} from '../../react/jsx/utils/stringParsing/extractMessageTrees/followHelpers.js';
import type { MessageImports } from './messageExports.js';
import { importedValue, literalSpecifier, stableValue } from './imports.js';

type Call = t.CallExpression | t.OptionalCallExpression;

export function messageHelper(path: NodePath, imports?: MessageImports) {
  const ref = importedValue(path);
  if (ref)
    return isGTMessageImportSource(ref.source)
      ? ref.name
      : imports?.get(ref.source)?.get(ref.name);
}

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

export function collectMessageCalls(
  file: string,
  hashes: string[],
  conditionNames: string[],
  imports?: MessageImports
) {
  const seen = new Set<Binding>();
  let follower: HelperFollower | undefined;

  function literal(call: NodePath<Call>) {
    const [argument] = call.get('arguments') as NodePath[];
    if (!argument) return;
    const text = literalSpecifier(stableValue(argument).node);
    if (text)
      hashes.push(hashSource({ source: text, dataFormat: 'MESSAGE_TREE' }));
  }

  function follow(binding: Binding | undefined, owner: string) {
    if (!binding || binding.constantViolations.length || seen.has(binding))
      return;
    seen.add(binding);
    for (const ref of binding.referencePaths) use(ref, owner);
  }

  function use(ref: NodePath, owner: string): void {
    const parent = ref.parentPath;
    if (!parent) return;
    if (
      parent.isAwaitExpression() ||
      parent.isTSAsExpression() ||
      parent.isTSSatisfiesExpression() ||
      parent.isTSNonNullExpression() ||
      parent.isTSTypeAssertion() ||
      parent.isParenthesizedExpression()
    )
      return use(parent, owner);
    if (
      parent.isVariableDeclarator() &&
      parent.node.init === ref.node &&
      t.isIdentifier(parent.node.id)
    ) {
      return follow(parent.scope.getBinding(parent.node.id.name), owner);
    }
    if (
      parent.isSequenceExpression() &&
      parent.node.expressions.at(-1) === ref.node
    )
      return use(parent, owner);
    if (!parent.isCallExpression() && !parent.isOptionalCallExpression())
      return;
    if (parent.node.callee === ref.node) return literal(parent);
    const local = (parent.get('callee') as NodePath).resolve();
    if (local.isFunction()) {
      const args = parent.node.arguments;
      const index = args.findIndex((arg) => arg === ref.node);
      if (
        index < 0 ||
        args.slice(0, index).some((arg) => t.isSpreadElement(arg))
      )
        return;
      const param = local.node.params.filter(
        (p) => !t.isIdentifier(p, { name: 'this' })
      )[index];
      const id = t.isAssignmentPattern(param) ? param.left : param;
      if (t.isIdentifier(id)) follow(local.scope.getOwnBinding(id.name), owner);
      return;
    }
    // Imported helpers use the same parameter and re-export lookup as tagged templates.
    follower ??= createHelperFollower({ conditionNames }, []);
    followTagArgument(
      parent,
      ref.node,
      undefined,
      owner,
      owner,
      follower,
      () => 'm'
    );
  }

  return (path: NodePath<Call>) => {
    const callee = path.get('callee') as NodePath;
    const helper = messageHelper(callee, imports);
    if (helper === 'useMessages' || helper === 'getMessages') {
      use(path, file);
    } else if (helper === 'msg' && path.node.arguments.length === 1) {
      literal(path);
    } else {
      const [first] = path.node.arguments;
      if (t.isObjectExpression(first)) {
        const hash = precomputedHash(first);
        if (hash && (fromTranslationHook(callee, imports) || helper === 't'))
          hashes.push(hash);
      }
      if (callee.isIdentifier()) {
        for (const arg of path.get('arguments') as NodePath[]) {
          if (
            (arg.isIdentifier() || arg.isMemberExpression()) &&
            messageHelper(arg, imports) === 'msg'
          )
            use(arg, file);
        }
      }
    }
    if (follower) {
      for (const param of follower.pending) follow(param.binding, param.file);
      follower.pending.length = 0;
    }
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

function parameterTag(path: NodePath) {
  const seen = new Set<Binding>();
  while (true) {
    const value = stableValue(path, seen);
    if (value.isIdentifier()) {
      const binding = value.scope.getBinding(value.node.name);
      return binding?.kind === 'param' && !binding.constantViolations.length;
    }
    if (value.isMemberExpression()) path = value.get('object');
    else if (value.isOptionalMemberExpression()) path = value.get('object');
    // TypeScript emits a conditional that returns void 0 for a nullish receiver.
    else if (
      value.isConditionalExpression() &&
      t.isUnaryExpression(value.node.consequent, { operator: 'void' })
    )
      path = value.get('alternate');
    else return false;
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
  const options =
    base && (directTag(base, imports) || parameterTag(base))
      ? configured?.node.arguments
      : undefined;
  const exact = !!options || directTag(tag, imports);
  if (!exact && messageHelper(tag, imports) !== 'part' && !parameterTag(tag))
    return;
  const node = t.inherits(
    t.taggedTemplateExpression(callee, t.templateLiteral(quasis, holes)),
    path.node
  );
  return { node, options, exact };
}

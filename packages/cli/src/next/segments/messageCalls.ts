import type { Binding, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { hashSource } from 'generaltranslation/id';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import {
  getArgumentIndex,
  getParameter,
} from '../../react/jsx/utils/stringParsing/extractMessageTrees/followHelpers.js';
import type { MessageImports } from './messageExports.js';
import {
  type ImportedValue,
  importedValue,
  literalSpecifier,
  staticKey,
  stableValue,
} from './imports.js';

type Call = t.CallExpression | t.OptionalCallExpression;

export function messageHelper(path: NodePath, imports?: MessageImports) {
  const ref = importedValue(path);
  if (ref)
    return isGTMessageImportSource(ref.source)
      ? ref.name
      : imports?.[ref.kind].get(ref.source)?.get(ref.name);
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

export type RendererArgument = {
  owner: string;
  callee: ImportedValue;
  member?: string;
  index: number;
  property?: string;
};

export function collectMessageCalls(
  file: string,
  hashes: string[],
  pending: RendererArgument[],
  imports?: MessageImports
) {
  const seen = new Set<t.Node>();

  function literal(call: NodePath<Call>) {
    const [argument] = call.get('arguments') as NodePath[];
    if (!argument) return;
    const text = literalSpecifier(stableValue(argument).node);
    if (text)
      hashes.push(hashSource({ source: text, dataFormat: 'MESSAGE_TREE' }));
  }

  function follow(
    binding: Binding | undefined,
    owner: string,
    property?: string
  ) {
    if (
      !binding ||
      (binding.constantViolations.length &&
        (binding.kind !== 'param' || !isStableParameter(binding)))
    )
      return;
    for (let ref of binding.referencePaths) {
      if (property !== undefined) {
        const member = ref.parentPath;
        if (
          (!member?.isMemberExpression() &&
            !member?.isOptionalMemberExpression()) ||
          member.node.object !== ref.node ||
          staticKey(member.node.property, member.node.computed) !== property
        )
          continue;
        ref = member;
      }
      if (seen.has(ref.node)) continue;
      seen.add(ref.node);
      use(ref, owner);
    }
  }

  function parameter(
    fn: NodePath<t.Function>,
    index: number,
    owner: string,
    property?: string
  ) {
    const binding = getParameter(fn, index);
    if (binding) return follow(binding, owner, property);
    if (property === undefined) return;
    const param = fn.node.params.filter(
      (p) => !t.isIdentifier(p, { name: 'this' })
    )[index];
    if (!t.isObjectPattern(param)) return;
    for (const prop of param.properties) {
      if (
        !t.isObjectProperty(prop) ||
        staticKey(prop.key, prop.computed) !== property
      )
        continue;
      const id = t.isAssignmentPattern(prop.value)
        ? prop.value.left
        : prop.value;
      if (t.isIdentifier(id)) follow(fn.scope.getOwnBinding(id.name), owner);
    }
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
    if (
      parent.isObjectProperty() &&
      parent.node.value === ref.node &&
      parent.parentPath.isObjectExpression()
    ) {
      const property = staticKey(parent.node.key, parent.node.computed);
      if (property !== undefined) pass(parent.parentPath, owner, property);
      return;
    }
    if (
      parent.isArrayExpression() &&
      parent.parentPath.isSpreadElement() &&
      typeof ref.key === 'number'
    ) {
      if (
        !parent.node.elements
          .slice(0, ref.key)
          .some((item) => t.isSpreadElement(item))
      )
        pass(parent.parentPath, owner, undefined, ref.key);
      return;
    }
    if (
      (parent.isCallExpression() || parent.isOptionalCallExpression()) &&
      parent.node.callee === ref.node
    )
      return literal(parent);
    pass(ref, owner);
  }

  function pass(ref: NodePath, owner: string, property?: string, offset = 0) {
    const call = ref.parentPath;
    if (!call?.isCallExpression() && !call?.isOptionalCallExpression()) return;
    const position = getArgumentIndex(call.node.arguments, ref.node);
    if (position === undefined) return;
    const index = position + offset;
    const callee = stableValue(call.get('callee') as NodePath);
    const local = callee.resolve();
    if (local.isFunction()) return parameter(local, index, owner, property);
    if (callee.isMemberExpression()) {
      const object = importedValue(callee.get('object'));
      const member = staticKey(callee.node.property, callee.node.computed);
      if (object && object.name !== '*' && member !== undefined) {
        pending.push({ owner, callee: object, member, index, property });
        return;
      }
    }
    const imported = importedValue(callee);
    if (imported && !isGTMessageImportSource(imported.source))
      pending.push({ owner, callee: imported, index, property });
  }

  function readCall(path: NodePath<Call>) {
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
      if (path.node.arguments.length) {
        for (const arg of path.get('arguments') as NodePath[]) {
          if (
            (arg.isIdentifier() || arg.isMemberExpression()) &&
            messageHelper(arg, imports) === 'msg'
          )
            use(arg, file);
        }
      }
    }
  }
  return { readCall, parameter };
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

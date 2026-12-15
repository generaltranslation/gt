import type { Binding, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { hashSource } from 'generaltranslation/id';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import {
  getArgumentIndex,
  getParameter,
} from '../../react/jsx/utils/stringParsing/extractMessageTrees/followHelpers.js';
import {
  messageHelper,
  rendererTarget,
  type MessageImports,
} from './messageExports.js';
import {
  type ImportedValue,
  importedValue,
  literalSpecifier,
  staticKey,
  stableValue,
} from './imports.js';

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

// TypeScript emits inline helpers, imports them from tslib, or uses Object.assign directly.
function propsHelper(callee: NodePath, factory?: ImportedValue) {
  if (factory?.source === 'tslib') return factory.name;
  if (
    t.matchesPattern(callee.node, 'Object.assign') &&
    !callee.scope.getBinding('Object')
  )
    return '__assign';
  if (!callee.isIdentifier()) return;
  const name = callee.node.name;
  if (name !== '__rest' && name !== '__assign') return;
  const binding = callee.scope.getBinding(name);
  if (!binding) return name;
  if (!binding.path.isVariableDeclarator()) return;
  const { init } = binding.path.node;
  if (
    t.isLogicalExpression(init, { operator: '||' }) &&
    t.isLogicalExpression(init.left, { operator: '&&' }) &&
    t.isThisExpression(init.left.left) &&
    t.isMemberExpression(init.left.right) &&
    t.isIdentifier(init.left.right.property, { name })
  )
    return name;
}

function declaresProperty(node: t.Node, property: string) {
  return t.isJSXAttribute(node)
    ? t.isJSXIdentifier(node.name, { name: property })
    : (t.isObjectMethod(node) || t.isObjectProperty(node)) &&
        staticKey(node.key, node.computed) === property;
}

function writesProperty(args: NodePath[], property: string) {
  return args.some((arg) => {
    const source = stableValue(arg);
    return (
      source.isObjectExpression() &&
      source.node.properties.some((prop) => declaresProperty(prop, property))
    );
  });
}

function overwrites(ref: NodePath, property: string) {
  const parent = ref.parentPath;
  if (
    parent?.isMemberExpression() &&
    parent.node.object === ref.node &&
    staticKey(parent.node.property, parent.node.computed) === property
  ) {
    const write = parent.parentPath;
    return (
      write.isAssignmentExpression({ operator: '=' }) &&
      write.node.left === parent.node &&
      write.parentPath.isExpressionStatement()
    );
  }
  if (
    !parent?.isCallExpression() ||
    parent.node.arguments[0] !== ref.node ||
    !parent.parentPath.isExpressionStatement()
  )
    return false;
  const callee = parent.get('callee');
  return (
    propsHelper(callee, importedValue(callee)) === '__assign' &&
    writesProperty(parent.get('arguments').slice(1), property)
  );
}

export type RendererArgument = {
  owner: string;
  // A CommonJS self-reference names an export in the current file.
  callee: ImportedValue | string;
  index: number;
  property?: string;
};

export function collectMessageCalls(
  file: string,
  hashes: string[],
  pending: RendererArgument[],
  imports?: MessageImports
) {
  const seen = new Map<t.Node, Set<string | undefined>>();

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
    property?: string,
    after?: NodePath<Call>
  ) {
    if (
      !binding ||
      (binding.constantViolations.length &&
        (binding.kind !== 'param' || !isStableParameter(binding)))
    )
      return;
    const origin = after?.node ?? binding.identifier;
    const keys = seen.get(origin) ?? new Set<string | undefined>();
    if (keys.has(property)) return;
    keys.add(property);
    seen.set(origin, keys);
    // A merge changes the target only for subsequent reads, up to the next definite write.
    const start = after ?? binding.path;
    const block =
      property === undefined ? undefined : start.getStatementParent()?.parent;
    for (const ref of binding.referencePaths) {
      if (
        after &&
        (ref.node.start ?? 0) < (after.node.end ?? 0) &&
        ref.getFunctionParent() === after.getFunctionParent()
      )
        continue;
      if (
        property !== undefined &&
        overwrites(ref, property) &&
        ref.getStatementParent()?.parent === block
      )
        break;
      use(ref, owner, property);
    }
  }

  function destructure(
    path: NodePath,
    id: t.Node,
    owner: string,
    property: string
  ) {
    if (t.isAssignmentPattern(id)) id = id.left;
    if (!t.isObjectPattern(id)) return;
    let taken = false;
    for (const prop of id.properties) {
      if (!taken && t.isRestElement(prop) && t.isIdentifier(prop.argument))
        follow(path.scope.getBinding(prop.argument.name), owner, property);
      if (
        !t.isObjectProperty(prop) ||
        staticKey(prop.key, prop.computed) !== property
      )
        continue;
      taken = true;
      const local = t.isAssignmentPattern(prop.value)
        ? prop.value.left
        : prop.value;
      if (t.isIdentifier(local))
        follow(path.scope.getBinding(local.name), owner);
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
    if (param) destructure(fn, param, owner, property);
  }

  function jsx(opening: NodePath, owner: string, property: string) {
    if (!opening.isJSXOpeningElement()) return;
    const name = opening.node.name;
    const id = t.isJSXMemberExpression(name) ? name.object : name;
    if (!t.isJSXIdentifier(id) || (id === name && t.react.isCompatTag(id.name)))
      return;
    const binding = opening.scope.getBinding(id.name);
    if (!binding || binding.constantViolations.length) return;
    const callee = binding.path.isFunction()
      ? binding.path
      : binding.path.getBindingIdentifierPaths()[id.name];
    if (callee)
      invoke(
        callee,
        0,
        owner,
        property,
        t.isJSXMemberExpression(name) ? name.property.name : undefined
      );
  }

  function overridden(ref: NodePath, property: string) {
    const element = ref.parentPath?.parentPath;
    if (
      property === 'children' &&
      element?.isJSXElement() &&
      t.react.buildChildren(element.node).length
    )
      return true;
    return ref
      .getAllNextSiblings()
      .some(({ node }) => declaresProperty(node, property));
  }

  function use(ref: NodePath, owner: string, property?: string): void {
    const parent = ref.parentPath;
    if (!parent) return;
    if (
      parent.isAwaitExpression() ||
      parent.isTSAsExpression() ||
      parent.isTSSatisfiesExpression() ||
      parent.isTSNonNullExpression() ||
      parent.isTSTypeAssertion() ||
      parent.isParenthesizedExpression() ||
      (parent.isSequenceExpression() &&
        parent.node.expressions.at(-1) === ref.node)
    )
      return use(parent, owner, property);
    if (parent.isVariableDeclarator() && parent.node.init === ref.node) {
      const id = parent.node.id;
      if (t.isIdentifier(id))
        follow(parent.scope.getBinding(id.name), owner, property);
      else if (property !== undefined) destructure(parent, id, owner, property);
      return;
    }
    if (property !== undefined) {
      if (
        (parent.isMemberExpression() || parent.isOptionalMemberExpression()) &&
        parent.node.object === ref.node &&
        staticKey(parent.node.property, parent.node.computed) === property
      )
        return use(parent, owner);
      if (parent.isJSXSpreadAttribute() && !overridden(parent, property))
        return jsx(parent.parentPath, owner, property);
      if (
        parent.isSpreadElement() &&
        parent.parentPath.isObjectExpression() &&
        !overridden(parent, property)
      )
        return use(parent.parentPath, owner, property);
    } else if (parent.isJSXExpressionContainer()) {
      const attr = parent.parentPath;
      if (
        attr.isJSXAttribute() &&
        t.isJSXIdentifier(attr.node.name) &&
        !overridden(attr, attr.node.name.name)
      )
        jsx(attr.parentPath, owner, attr.node.name.name);
      if (attr.isJSXElement()) {
        const children = t.react.buildChildren(attr.node);
        if (children.length === 1 && children[0] === ref.node)
          jsx(attr.get('openingElement'), owner, 'children');
      }
      return;
    } else if (
      parent.isObjectProperty() &&
      parent.node.value === ref.node &&
      parent.parentPath.isObjectExpression()
    ) {
      const key = staticKey(parent.node.key, parent.node.computed);
      if (key !== undefined && !overridden(parent, key))
        use(parent.parentPath, owner, key);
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
        pass(parent.parentPath, owner, property, ref.key);
      return;
    }
    if (
      property === undefined &&
      (parent.isCallExpression() || parent.isOptionalCallExpression()) &&
      parent.node.callee === ref.node
    )
      return literal(parent);
    pass(ref, owner, property);
  }

  function pass(ref: NodePath, owner: string, property?: string, offset = 0) {
    const call = ref.parentPath;
    if (!call?.isCallExpression() && !call?.isOptionalCallExpression()) return;
    const position = getArgumentIndex(call.node.arguments, ref.node);
    if (position === undefined) return;
    const callee = call.get('callee') as NodePath;
    const index = position + offset;
    const factory = importedValue(callee);
    const args = call.get('arguments') as NodePath[];
    if (property !== undefined) {
      const helper = propsHelper(callee, factory);
      if (helper === '__rest' && index === 0) {
        const excluded = call.node.arguments[1];
        if (
          t.isArrayExpression(excluded) &&
          !excluded.elements.some((key) =>
            t.isStringLiteral(key, { value: property })
          )
        )
          use(call, owner, property);
        return;
      }
      if (helper === '__assign') {
        if (writesProperty(args.slice(index + 1), property)) return;
        use(call, owner, property);
        const target = args[0];
        if (
          index > 0 &&
          target?.isIdentifier() &&
          stableValue(target).isObjectExpression()
        )
          follow(
            target.scope.getBinding(target.node.name),
            owner,
            property,
            call
          );
        return;
      }
    }
    const component = args[0];
    if (component && factory) {
      const classic =
        factory.source === 'react' && factory.name === 'createElement';
      if (classic && args.length >= 3) {
        if (index === 2 && args.length === 3 && property === undefined)
          return invoke(component, 0, owner, 'children');
        if (property === 'children') return;
      }
      if (
        index === 1 &&
        property !== undefined &&
        (classic ||
          (factory.source === 'react/jsx-runtime' &&
            ['jsx', 'jsxs'].includes(factory.name)) ||
          (factory.source === 'react/jsx-dev-runtime' &&
            factory.name === 'jsxDEV'))
      )
        return invoke(component, 0, owner, property);
    }
    invoke(callee, index, owner, property);
  }

  function invoke(
    callee: NodePath,
    index: number,
    owner: string,
    property?: string,
    member?: string
  ) {
    const { fn, imported, localExport } = rendererTarget(callee, member);
    if (fn) return parameter(fn, index, owner, property);
    if (imported && isGTMessageImportSource(imported.source)) return;
    const target = localExport ?? imported;
    if (target !== undefined)
      pending.push({ owner, callee: target, index, property });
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

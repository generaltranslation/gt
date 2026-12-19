import type { Binding, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import {
  findBindingFunction,
  helperBinding,
  isReassigned,
  isTypeReference,
  readsArguments,
  visibleBinding,
  type FoundFunction,
  type HelperFollower,
} from './followHelpers.js';
import { isTypeWrapper } from './staticValues.js';

/** The functions a parameter can hold, with null where it can be undefined. */
export type CallbackValues = (FoundFunction | null)[];

/** The functions each callback parameter of a followed function holds in one call, or undefined when unknown. */
export type CallbackEnv = Map<Binding, CallbackValues | undefined>;

/** Where the expressions being resolved are evaluated. */
export type CallbackScope = {
  /** The callbacks of the function the expressions are written in. */
  env: CallbackEnv | undefined;
  /** The function that created the translator, whose callers all pair their callbacks with it. */
  hookOwner: t.Node | undefined;
  file: string;
  follower: HelperFollower;
};

type Resolution = CallbackScope & {
  /** Set once a translator created by `hookOwner` is paired with every caller's callbacks. */
  enumerate: boolean;
  depth: number;
};

const maxDepth = 32;

function unwrapPath(path: NodePath): NodePath {
  while (isTypeWrapper(path.node) || path.isParenthesizedExpression()) {
    path = path.get('expression') as NodePath;
  }
  return path;
}

function staticKey(
  node: t.ObjectProperty | t.ObjectMethod | t.MemberExpression,
  key: t.Node
): string | undefined {
  if (t.isStringLiteral(key)) return key.value;
  if (node.computed) return;
  if (t.isIdentifier(key)) return key.name;
  if (t.isNumericLiteral(key)) return String(key.value);
}

/** The position of a plain parameter, which a call's argument at that index sets. */
function parameterPosition(binding: Binding) {
  const fn = binding.path.parentPath;
  if (binding.kind !== 'param' || !fn?.isFunction()) return;
  const params = fn
    .get('params')
    .filter((param) => !param.isIdentifier({ name: 'this' }));
  const index = params.findIndex((param) => param.node === binding.path.node);
  const param = params[index];
  if (!param) return;
  const id = param.isAssignmentPattern() ? param.node.left : param.node;
  if (id !== binding.identifier) return;
  if (params.slice(0, index).some((p) => p.isRestElement())) return;
  return { fn, index, param };
}

/** The binding that names a function declared or assigned once; an export counts as one of its references. */
function functionBinding(fn: NodePath<t.Function>): Binding | undefined {
  if (fn.isFunctionExpression() && fn.node.id) return;
  const declaration = fn.parentPath;
  const id = fn.isFunctionDeclaration()
    ? fn.node.id
    : declaration.isVariableDeclarator() && declaration.node.init === fn.node
      ? declaration.node.id
      : undefined;
  if (!t.isIdentifier(id)) return;
  const helper = declaration.scope.getBinding(id.name);
  return helper && !isReassigned(helper) ? helper : undefined;
}

/** Each argument passed at `index` to the function a binding names, or undefined when a reference is not a call. */
function callArguments(
  helper: Binding,
  index: number
): (NodePath | null)[] | undefined {
  const args: (NodePath | null)[] = [];
  for (const ref of helper.referencePaths) {
    if (isTypeReference(ref)) continue;
    const call = ref.parentPath;
    if (
      !call?.isCallExpression() ||
      call.node.callee !== ref.node ||
      visibleBinding(ref.scope, helper.identifier.name) !== helper
    )
      return;
    const argument = argumentAt(call, index);
    if (argument === undefined) return;
    args.push(argument);
  }
  return args;
}

/** The elements a spread passes, when it spreads an array literal or a const array used only in spreads. */
function spreadElements(path: NodePath): (NodePath | null)[] | undefined {
  path = unwrapPath(path);
  if (path.isIdentifier()) {
    const binding = visibleBinding(path.scope, path.node.name);
    const declarator = binding?.path;
    if (
      binding?.kind !== 'const' ||
      !binding.constant ||
      !declarator?.isVariableDeclarator() ||
      !t.isIdentifier(declarator.node.id) ||
      binding.referencePaths.some((ref) => {
        let parent = ref.parentPath;
        while (parent && isTypeWrapper(parent.node)) parent = parent.parentPath;
        return !parent?.isSpreadElement() && !isTypeReference(ref);
      })
    )
      return;
    path = unwrapPath(declarator.get('init') as NodePath);
  }
  if (!path.isArrayExpression()) return;
  const elements: (NodePath | null)[] = [];
  for (const element of path.get('elements')) {
    if (element.isSpreadElement()) return;
    elements.push(element.node ? (element as NodePath) : null);
  }
  return elements;
}

/** The argument at `index`, null when the call passes none, or undefined when a spread hides it. */
export function argumentAt(
  call: NodePath<t.CallExpression>,
  index: number
): NodePath | null | undefined {
  let position = 0;
  for (const argument of call.get('arguments')) {
    if (!argument.isSpreadElement()) {
      if (position === index) return argument;
      position++;
      continue;
    }
    const elements = spreadElements(argument.get('argument'));
    if (!elements) return;
    if (index < position + elements.length) return elements[index - position];
    position += elements.length;
  }
  return null;
}

/** The parameter, when the values of `binding` are those of every call of its function. */
function enumerableParameter(binding: Binding, scope: Resolution) {
  const position = parameterPosition(binding);
  if (
    !position ||
    isReassigned(binding) ||
    readsArguments(position.fn) ||
    (!scope.enumerate && position.fn.node !== scope.hookOwner)
  )
    return;
  const helper = functionBinding(position.fn);
  return helper && { ...position, helper };
}

function withDefault(
  param: NodePath,
  values: CallbackValues,
  scope: Resolution
): CallbackValues | undefined {
  if (!values.includes(null) || !param.isAssignmentPattern()) return values;
  const fallback = resolveValues(param.get('right'), {
    ...scope,
    env: undefined,
    hookOwner: undefined,
    enumerate: false,
  });
  return fallback && [...values.filter((value) => value), ...fallback];
}

const enumerated = new WeakMap<Binding, CallbackValues | undefined>();
const enumerating = new Set<Binding>();

function enumerateParameter(
  binding: Binding,
  scope: Resolution
): CallbackValues | undefined {
  const parameter = enumerableParameter(binding, scope);
  if (!parameter) return;
  if (enumerated.has(binding)) return enumerated.get(binding);
  // A recursive call passes on what the other calls pass.
  if (enumerating.has(binding)) return [];
  enumerating.add(binding);
  let values: CallbackValues | undefined;
  try {
    values = collectArguments(parameter, scope);
  } finally {
    enumerating.delete(binding);
  }
  if (!enumerating.size) enumerated.set(binding, values);
  return values;
}

function collectArguments(
  parameter: NonNullable<ReturnType<typeof enumerableParameter>>,
  scope: Resolution
): CallbackValues | undefined {
  const args = callArguments(parameter.helper, parameter.index);
  if (!args) return;
  const inner = { ...scope, env: undefined, enumerate: true };
  const values: CallbackValues = [];
  for (const argument of args) {
    const resolved = resolveValues(argument, inner);
    if (!resolved) return;
    values.push(...resolved);
  }
  return withDefault(parameter.param, values, scope);
}

/** The functions a parameter holds, or undefined when they are unknown. */
export function resolveParameter(
  binding: Binding,
  scope: CallbackScope
): CallbackValues | undefined {
  return resolveParameterIn(binding, { ...scope, enumerate: false, depth: 0 });
}

function resolveParameterIn(
  binding: Binding,
  scope: Resolution
): CallbackValues | undefined {
  if (scope.env?.has(binding)) return scope.env.get(binding);
  return enumerateParameter(binding, scope);
}

const fieldReads = new WeakMap<Binding, boolean>();

/** Whether every use of `binding` reads a static field or spreads it, so no field changes. */
function readsFieldsOnly(binding: Binding): boolean {
  const cached = fieldReads.get(binding);
  if (cached !== undefined) return cached;
  const reads = binding.referencePaths.every((ref) => {
    if (isTypeReference(ref)) return true;
    const parent = ref.parentPath;
    if (parent?.isSpreadElement()) return true;
    if (
      !parent?.isMemberExpression() ||
      parent.node.object !== ref.node ||
      staticKey(parent.node, parent.node.property) === undefined
    )
      return false;
    const use = parent.parentPath;
    return !(
      (use.isAssignmentExpression() && use.node.left === parent.node) ||
      (use.isForXStatement() && use.node.left === parent.node) ||
      use.isUpdateExpression() ||
      use.isUnaryExpression({ operator: 'delete' }) ||
      (use.isCallExpression() && use.node.callee === parent.node)
    );
  });
  fieldReads.set(binding, reads);
  return reads;
}

/** The object literals an expression can be, or undefined when unknown. */
function resolveObjects(
  path: NodePath | null,
  scope: Resolution
): NodePath<t.ObjectExpression>[] | undefined {
  if (!path || scope.depth > maxDepth) return;
  path = unwrapPath(path);
  if (path.isObjectExpression()) return [path];
  if (!path.isIdentifier()) return;
  const binding = visibleBinding(path.scope, path.node.name);
  if (!binding || !readsFieldsOnly(binding)) return;
  const inner = { ...scope, depth: scope.depth + 1 };
  if (
    binding.kind === 'const' &&
    binding.constant &&
    binding.path.isVariableDeclarator()
  ) {
    return resolveObjects(binding.path.get('init') as NodePath, inner);
  }
  const parameter = enumerableParameter(binding, scope);
  const args = parameter && callArguments(parameter.helper, parameter.index);
  if (!args) return;
  const objects: NodePath<t.ObjectExpression>[] = [];
  const fallback = parameter.param.isAssignmentPattern()
    ? parameter.param.get('right')
    : null;
  for (const argument of args) {
    // Reading a field of a missing object throws, so it calls no callback.
    if (!argument && !fallback) continue;
    const resolved = resolveObjects(argument ?? fallback, {
      ...inner,
      env: undefined,
      enumerate: true,
    });
    if (!resolved) return;
    objects.push(...resolved);
  }
  return objects;
}

/** The values of field `name` of an object literal, 'absent' when it has none. */
function lookupField(
  object: NodePath<t.ObjectExpression>,
  name: string,
  scope: Resolution
): CallbackValues | 'absent' | undefined {
  const properties = object.get('properties');
  for (let i = properties.length - 1; i >= 0; i--) {
    // i stays within the properties.
    const property = properties[i]!;
    if (property.isSpreadElement()) {
      const [source, other] =
        resolveObjects(property.get('argument'), {
          ...scope,
          depth: scope.depth + 1,
        }) ?? [];
      if (!source || other) return;
      const found = lookupField(source, name, scope);
      if (found !== 'absent') return found;
      continue;
    }
    if (!property.isObjectProperty() && !property.isObjectMethod()) return;
    const key = staticKey(property.node, property.node.key);
    if (key === undefined) return;
    // A __proto__ field sets the prototype, which can supply the field.
    if (key === '__proto__' && property.isObjectProperty()) return;
    if (key !== name) continue;
    if (property.isObjectMethod()) {
      return property.node.kind === 'method'
        ? [{ fn: property, file: scope.file }]
        : undefined;
    }
    return resolveValues(property.get('value') as NodePath, scope);
  }
  return 'absent';
}

function resolveValues(
  path: NodePath | null,
  scope: Resolution
): CallbackValues | undefined {
  if (!path) return [null];
  if (scope.depth > maxDepth) return;
  path = unwrapPath(path);
  if (path.isArrowFunctionExpression() || path.isFunctionExpression()) {
    return [{ fn: path, file: scope.file }];
  }
  if (path.isUnaryExpression({ operator: 'void' })) {
    return path.get('argument').isLiteral() ? [null] : undefined;
  }
  if (path.isMemberExpression()) {
    const name = staticKey(path.node, path.node.property);
    const objects =
      name === undefined
        ? undefined
        : resolveObjects(path.get('object'), {
            ...scope,
            depth: scope.depth + 1,
          });
    if (name === undefined || !objects) return;
    const values: CallbackValues = [];
    for (const object of objects) {
      const found = lookupField(object, name, scope);
      if (!found) return;
      values.push(...(found === 'absent' ? [null] : found));
    }
    return values;
  }
  if (!path.isIdentifier()) return;
  const { name } = path.node;
  if (!path.scope.getBinding(name))
    return name === 'undefined' ? [null] : undefined;
  if (!visibleBinding(path.scope, name)) return;
  const binding = helperBinding(path.scope, name);
  if (!binding || binding.kind === 'module') return;
  if (binding.kind === 'param') {
    return resolveParameterIn(binding, { ...scope, depth: scope.depth + 1 });
  }
  const found = findBindingFunction(
    binding,
    scope.file,
    scope.follower,
    new Set()
  );
  return found && !found.reassigned ? [found] : undefined;
}

const callbackParameterCache = new WeakMap<Binding, Binding[]>();

/**
 * The other parameters of the function that `tag` is a parameter of, which a
 * call that receives the tag calls or passes on.
 */
function callbackParameters(tag: Binding): Binding[] {
  const cached = callbackParameterCache.get(tag);
  if (cached) return cached;
  const fn = tag.path.parentPath?.node;
  const found = new Set<Binding>();
  for (const ref of tag.referencePaths) {
    let argument: NodePath = ref;
    for (;;) {
      const parent = argument.parentPath;
      if (
        parent &&
        (isTypeWrapper(parent.node) ||
          (parent.isCallExpression() && parent.node.callee === argument.node))
      ) {
        argument = parent;
        continue;
      }
      break;
    }
    const call = argument.parentPath;
    if (
      !call?.isCallExpression() ||
      !call.node.arguments.includes(argument.node as t.Expression)
    )
      continue;
    for (const node of [call.node.callee, ...call.node.arguments]) {
      const id = t.isExpression(node) ? node : undefined;
      if (!t.isIdentifier(id)) continue;
      const binding = call.scope.getBinding(id.name);
      if (
        binding &&
        binding !== tag &&
        binding.kind === 'param' &&
        binding.path.parentPath?.node === fn
      )
        found.add(binding);
    }
  }
  const parameters = [...found];
  callbackParameterCache.set(tag, parameters);
  return parameters;
}

/**
 * The callbacks that `call` passes to the function that receives a tag as
 * `param`, keyed so that calls passing the same functions share one key.
 */
export function getCallEnv(
  param: Binding,
  call: NodePath<t.CallExpression>,
  scope: CallbackScope
): { env: CallbackEnv; key: string } | undefined {
  const parameters = callbackParameters(param);
  if (!parameters.length) return;
  const resolution: Resolution = { ...scope, enumerate: false, depth: 0 };
  const env: CallbackEnv = new Map();
  const keys: string[] = [];
  for (const binding of parameters) {
    const position = parameterPosition(binding);
    const argument =
      position && !isReassigned(binding)
        ? argumentAt(call, position.index)
        : undefined;
    const resolved =
      argument === undefined ? undefined : resolveValues(argument, resolution);
    const values =
      position && resolved && withDefault(position.param, resolved, resolution);
    env.set(binding, values);
    const names = values
      ? [
          ...new Set(
            values.map((value) =>
              value ? `${value.file}:${value.fn.node.start}` : 'undefined'
            )
          ),
        ].sort()
      : ['?'];
    keys.push(`${binding.identifier.start}=${names.join(',')}`);
  }
  return { env, key: keys.join(';') };
}

const callOnly = new WeakMap<Binding, boolean>();

/** Whether every use of a callback parameter calls it or passes it to a call. */
export function isOnlyCalledOrPassed(binding: Binding): boolean {
  const cached = callOnly.get(binding);
  if (cached !== undefined) return cached;
  const only = binding.referencePaths.every((ref) => {
    if (isTypeReference(ref)) return true;
    const parent = ref.parentPath;
    return (
      parent?.isCallExpression() &&
      (parent.node.callee === ref.node ||
        parent.node.arguments.includes(ref.node as t.Expression))
    );
  });
  callOnly.set(binding, only);
  return only;
}

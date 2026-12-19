import type { Binding, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import {
  INLINE_TRANSLATION_HOOK,
  INLINE_TRANSLATION_HOOK_ASYNC,
} from '../../constants.js';
import {
  getKey,
  getParameter,
  getParameterKey,
  isReassigned,
  isTypeReference,
  queueParameter,
  readsArguments,
  visibleBinding,
  type HelperFollower,
} from './followHelpers.js';
import { getImportedName } from './imports.js';
import { isTypeWrapper } from './staticValues.js';
import type { TagOptions } from './types.js';

/** The call each function was entered through, by function. */
type Sites = ReadonlyMap<t.Node, NodePath<t.CallExpression>>;

/**
 * A statically read value: `absent` when the key is missing or the value is
 * undefined, `expand` when it depends on the arguments of a function not in
 * the sites, or undefined when it cannot be read.
 */
type Resolution =
  | { path: NodePath }
  | { absent: 'missing' | 'undefined' }
  | { expand: NodePath<t.Function> }
  | undefined;

const missing = { absent: 'missing' } as const;
const maxDepth = 64;
const maxContexts = 256;
const maxSites = 4;

/** Whether `path` is assigned, updated or deleted. */
export function isWriteTarget(path: NodePath): boolean {
  const parent = path.parentPath;
  if (!parent) return false;
  return (
    parent.isUpdateExpression() ||
    parent.isUnaryExpression({ operator: 'delete' }) ||
    parent.isArrayPattern() ||
    parent.isRestElement() ||
    ((parent.isAssignmentExpression() ||
      parent.isAssignmentPattern() ||
      parent.isForXStatement()) &&
      parent.node.left === path.node) ||
    (parent.isObjectProperty() &&
      parent.parentPath.isObjectPattern() &&
      parent.node.value === path.node)
  );
}

/** The member expression that reads a field of `ref`, through type assertions. */
export function getFieldRead(
  ref: NodePath
): NodePath<t.MemberExpression> | undefined {
  let target = ref;
  while (target.parentPath && isTypeWrapper(target.parentPath.node)) {
    target = target.parentPath;
  }
  const member = target.parentPath;
  return member?.isMemberExpression() && member.node.object === target.node
    ? member
    : undefined;
}

const memberWrites = new WeakMap<Binding, boolean>();

function writesMember(binding: Binding): boolean {
  let writes = memberWrites.get(binding);
  if (writes === undefined) {
    writes = binding.referencePaths.some((ref) => {
      const member = getFieldRead(ref);
      return !!member && isWriteTarget(member);
    });
    memberWrites.set(binding, writes);
  }
  return writes;
}

/**
 * Whether a member written after a value under `key` replaces it: 'caller'
 * when that depends on the arguments a function is called with.
 */
export function getOverwrite(
  member: NodePath,
  key: string
): 'yes' | 'no' | 'unknown' | 'caller' {
  if (!member.isSpreadElement()) {
    const name = getKey(member.node as t.ObjectMember, member.scope);
    return name === undefined ? 'unknown' : name === key ? 'yes' : 'no';
  }
  const value = resolveValue(member.get('argument'), [key], new Map());
  if (!value) return 'unknown';
  if ('expand' in value) return 'caller';
  return 'absent' in value && value.absent === 'missing' ? 'no' : 'yes';
}

function resolveValue(
  path: NodePath,
  fields: readonly string[],
  sites: Sites,
  depth = 0
): Resolution {
  if (depth > maxDepth) return;
  const next = (p: NodePath, f: readonly string[]) =>
    resolveValue(p, f, sites, depth + 1);
  if (isTypeWrapper(path.node)) {
    return next(path.get('expression') as NodePath, fields);
  }
  if (path.isIdentifier()) {
    const binding = visibleBinding(path.scope, path.node.name);
    if (binding) return resolveBinding(binding, fields, sites, depth + 1);
    if (path.node.name !== 'undefined') return;
    return fields.length ? missing : { absent: 'undefined' };
  }
  if (path.isMemberExpression()) {
    const key = getKey(path.node, path.scope);
    return key === undefined
      ? undefined
      : next(path.get('object'), [key, ...fields]);
  }
  if (!fields.length) return { path };
  if (!path.isObjectExpression()) return;
  const [field, ...rest] = fields;
  const members = path.get('properties');
  for (let i = members.length - 1; i >= 0; i--) {
    const member = members[i]!; // i is within members
    if (member.isSpreadElement()) {
      const value = next(member.get('argument'), fields);
      if (value && 'absent' in value && value.absent === 'missing') continue;
      return value;
    }
    const key = getKey(member.node as t.ObjectMember, member.scope);
    if (key === undefined) return;
    if (key !== field) continue;
    if (member.isObjectProperty()) return next(member.get('value'), rest);
    return member.isObjectMethod({ kind: 'method' }) && !rest.length
      ? { path: member }
      : undefined;
  }
  return missing;
}

function resolveBinding(
  binding: Binding,
  fields: readonly string[],
  sites: Sites,
  depth: number
): Resolution {
  const { path } = binding;
  if (binding.kind === 'param') {
    const fn = path.parentPath;
    if (!fn?.isFunction() || path.listKey !== 'params') return;
    const site = sites.get(fn.node);
    if (!site) return { expand: fn };
    const argument = getSiteArgument(fn.node, path.node, site);
    if (argument === undefined) return;
    return resolvePattern(
      path,
      binding.identifier,
      fields,
      (f) =>
        argument === null
          ? missing
          : resolveValue(argument, f, sites, depth + 1),
      sites,
      depth
    );
  }
  if (isReassigned(binding)) return;
  if (path.isVariableDeclarator()) {
    const init = path.get('init');
    if (!init.node || (fields.length && writesMember(binding))) return;
    return resolvePattern(
      path.get('id'),
      binding.identifier,
      fields,
      (f) => resolveValue(init as NodePath, f, sites, depth + 1),
      sites,
      depth
    );
  }
  if (path.isFunctionDeclaration() && !fields.length) return { path };
}

/** The value a pattern gives `target`, from the value `valueOf` reads at each fields. */
function resolvePattern(
  pattern: NodePath,
  target: t.Identifier,
  fields: readonly string[],
  valueOf: (fields: readonly string[]) => Resolution,
  sites: Sites,
  depth: number
): Resolution {
  if (pattern.node === target) return valueOf(fields);
  if (pattern.isAssignmentPattern()) {
    const value = valueOf([]);
    if (!value || 'expand' in value) return value;
    const read =
      'absent' in value
        ? (f: readonly string[]) =>
            resolveValue(pattern.get('right'), f, sites, depth + 1)
        : valueOf;
    return resolvePattern(
      pattern.get('left'),
      target,
      fields,
      read,
      sites,
      depth
    );
  }
  if (!pattern.isObjectPattern()) return;
  const keys: string[] = [];
  for (const property of pattern.node.properties) {
    if (t.isRestElement(property)) continue;
    const key = getKey(property, pattern.scope);
    if (key === undefined) return;
    keys.push(key);
  }
  for (const property of pattern.get('properties')) {
    const { start, end } = property.node;
    if (
      start == null ||
      end == null ||
      target.start == null ||
      target.start < start ||
      target.start >= end
    )
      continue;
    if (property.isRestElement()) {
      const [field] = fields;
      if (property.node.argument !== target || field === undefined) return;
      return keys.includes(field) ? missing : valueOf(fields);
    }
    const key = getKey(property.node as t.ObjectProperty, pattern.scope)!; // checked above
    return resolvePattern(
      property.get('value') as NodePath,
      target,
      fields,
      (f) => valueOf([key, ...f]),
      sites,
      depth
    );
  }
}

/** The argument `site` passes `param`, null when it passes none. */
function getSiteArgument(
  fn: t.Function,
  param: t.Node,
  site: NodePath<t.CallExpression>
): NodePath | null | undefined {
  const params = fn.params.filter((p) => !t.isIdentifier(p, { name: 'this' }));
  const index = params.indexOf(param as t.Function['params'][number]);
  if (index < 0 || params.slice(0, index).some((p) => t.isRestElement(p))) {
    return;
  }
  const args = site.get('arguments');
  if (args.slice(0, index + 1).some((arg) => arg.isSpreadElement())) return;
  return args[index] ?? null;
}

/** The options of a useGT() or getGT() tag that `path` creates or configures. */
function getTag(
  path: NodePath,
  sites: Sites,
  depth = 0
): { options: TagOptions | undefined; at: t.Node } | undefined {
  while (isTypeWrapper(path.node) || path.isAwaitExpression()) {
    path = path.isAwaitExpression()
      ? path.get('argument')
      : (path.get('expression') as NodePath);
  }
  if (!path.isCallExpression() || depth > maxDepth) return;
  const callee = path.get('callee');
  if (callee.isIdentifier() && isHookImport(callee)) {
    return { options: undefined, at: path.node };
  }
  if (!t.isObjectExpression(path.node.arguments[0])) return;
  const base = resolveValue(callee, [], sites);
  const tag = base && 'path' in base && getTag(base.path, sites, depth + 1);
  return tag && !tag.options
    ? { options: path.node.arguments, at: path.node }
    : undefined;
}

function isHookImport(id: NodePath<t.Identifier>): boolean {
  const specifier = id.scope.getBinding(id.node.name)?.path;
  if (!specifier?.isImportSpecifier() || specifier.node.importKind === 'type')
    return false;
  const declaration = specifier.parentPath;
  const name = getImportedName(specifier.node);
  return (
    declaration.isImportDeclaration() &&
    declaration.node.importKind !== 'type' &&
    isGTMessageImportSource(declaration.node.source.value) &&
    (name === INLINE_TRANSLATION_HOOK || name === INLINE_TRANSLATION_HOOK_ASYNC)
  );
}

/** Every call of a function that only this file calls, or undefined when it can escape. */
function getCallSites(
  fn: NodePath<t.Function>
): NodePath<t.CallExpression>[] | undefined {
  if (readsArguments(fn)) return;
  const declarator = fn.parentPath;
  const declaration = fn.isFunctionDeclaration()
    ? fn
    : declarator?.isVariableDeclarator() && declarator.node.init === fn.node
      ? declarator
      : undefined;
  const id = fn.isFunctionDeclaration()
    ? fn.node.id
    : (declaration?.node as t.VariableDeclarator | undefined)?.id;
  if (!declaration || !t.isIdentifier(id)) return;
  const statement = fn.isFunctionDeclaration()
    ? fn.parentPath
    : declaration.parentPath?.parentPath;
  if (
    statement?.isExportNamedDeclaration() ||
    statement?.isExportDefaultDeclaration()
  )
    return;
  const helper = declaration.parentPath?.scope.getBinding(id.name);
  if (!helper || helper.path.node !== declaration.node || isReassigned(helper))
    return;
  const sites: NodePath<t.CallExpression>[] = [];
  for (const ref of helper.referencePaths) {
    if (isTypeReference(ref)) continue;
    const call = ref.parentPath;
    if (
      !call?.isCallExpression() ||
      call.node.callee !== ref.node ||
      visibleBinding(ref.scope, id.name) !== helper
    )
      return;
    sites.push(call);
  }
  return sites;
}

/** Whether `callee` reads a field of an object, as in `options.render` or `{ render } = options`. */
function readsField(callee: NodePath): boolean {
  while (isTypeWrapper(callee.node)) {
    callee = callee.get('expression') as NodePath;
  }
  if (callee.isMemberExpression()) return true;
  if (!callee.isIdentifier()) return false;
  const binding = callee.scope.getBinding(callee.node.name);
  const pattern = binding?.path.isVariableDeclarator()
    ? binding.path.node.id
    : binding?.kind === 'param'
      ? binding.path.node
      : undefined;
  return t.isAssignmentPattern(pattern)
    ? t.isObjectPattern(pattern.left)
    : t.isObjectPattern(pattern);
}

/**
 * Follows a tag that `call` passes to a callback its caller supplies in an
 * object, as in `options.render(options.t)`, by reading the callback and the
 * tag from each call that reaches it. False when a caller cannot be read.
 */
export function followSiteCallbacks(
  call: NodePath<t.CallExpression>,
  argument: NodePath,
  index: number,
  file: string,
  follower: HelperFollower,
  getOptionsKey: (
    options: TagOptions | undefined,
    at: t.Node
  ) => string | undefined
): boolean {
  const callee = call.get('callee');
  if (!readsField(callee)) return false;
  const pending: Sites[] = [new Map()];
  const found: {
    param: Binding;
    options: TagOptions | undefined;
    at: t.Node;
  }[] = [];
  let contexts = 0;
  for (let sites = pending.pop(); sites; sites = pending.pop()) {
    if (++contexts > maxContexts) return false;
    const fn = resolveValue(callee, [], sites);
    const tag = fn && 'path' in fn ? resolveValue(argument, [], sites) : fn;
    const blocked =
      fn && 'expand' in fn ? fn : tag && 'expand' in tag ? tag : undefined;
    if (blocked) {
      const callers =
        sites.size < maxSites ? getCallSites(blocked.expand) : undefined;
      if (!callers) return false;
      for (const caller of callers) {
        pending.push(new Map(sites).set(blocked.expand.node, caller));
      }
      continue;
    }
    // A callback found without a caller is a lookup table, not a caller's callback.
    if (!fn || !tag || 'expand' in fn || 'expand' in tag || !sites.size)
      return false;
    if ('absent' in fn || 'absent' in tag) continue;
    const callback = fn.path;
    if (!callback.isFunction() || readsArguments(callback)) return false;
    const value = getTag(tag.path, sites);
    if (!value) return false;
    const target = getParameter(callback, index, []);
    if (target === undefined) return false;
    if (target !== null) found.push({ param: target.param, ...value });
  }
  // Queued only once every caller is read, so the result does not depend on their order.
  for (const { param, options, at } of found) {
    const key = getOptionsKey(options, at);
    if (key === undefined) continue;
    queueParameter(
      { param, fields: [], paramKey: getParameterKey(file, param, []), file },
      key,
      options,
      file,
      follower
    );
  }
  return true;
}

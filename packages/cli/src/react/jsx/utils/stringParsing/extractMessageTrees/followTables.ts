import type { Binding, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import {
  findImportedBinding,
  isTypeReference,
  visibleBinding,
  type HelperFollower,
} from './followHelpers.js';
import { isTypeWrapper } from './staticValues.js';

/** The call or element that passed a followed tag into `fn`. */
export type CallSite = {
  fn: t.Node;
  call: NodePath<
    t.CallExpression | t.OptionalCallExpression | t.JSXOpeningElement
  >;
};

/** A key read from a table: one name, a finite set of names, or any key (undefined). */
type Key = string | Set<string> | undefined;

type Value = { path: NodePath; file: string };

type FunctionValue = { fn: NodePath<t.Function>; file: string };

/** A key that a table does not have, which reads undefined. */
const missing = 'missing';

type Resolved = (Value | typeof missing)[] | undefined;

type Resolution = {
  site: CallSite | undefined;
  follower: HelperFollower;
  steps: number;
};

const maxSteps = 2000;

const iterationMethods = new Set(
  'map flatMap forEach filter find findLast some every'.split(' ')
);

const mutatingMethods = new Set(
  'push pop shift unshift splice sort reverse fill copyWithin'.split(' ')
);

/**
 * The functions `callee`, an expression that reads a lookup table, can be,
 * and whether it can also be undefined. Undefined when a value is unknown,
 * is not a function, or comes from a table that is mutated or escapes.
 */
export function resolveCallee(
  callee: NodePath,
  file: string,
  site: CallSite | undefined,
  follower: HelperFollower
): { fns: FunctionValue[]; mayMiss: boolean } | undefined {
  const values = resolveValues(callee, file, [], {
    site,
    follower,
    steps: maxSteps,
  });
  if (!values) return;
  const fns: FunctionValue[] = [];
  let mayMiss = false;
  for (const value of values) {
    if (value === missing) mayMiss = true;
    else if (value.path.isFunction())
      fns.push({ fn: value.path, file: value.file });
    else return;
  }
  return { fns, mayMiss };
}

function resolveValues(
  path: NodePath,
  file: string,
  keys: Key[],
  r: Resolution,
  seen: ReadonlySet<t.Node> = new Set()
): Resolved {
  if (--r.steps < 0 || seen.has(path.node)) return;
  while (isTypeWrapper(path.node)) path = path.get('expression') as NodePath;
  const inner = new Set(seen).add(path.node);
  const next: Next = (value, valueKeys, valueFile = file) =>
    resolveValues(value, valueFile, valueKeys, r, inner);
  if (path.isMemberExpression() || path.isOptionalMemberExpression()) {
    const key = memberKey(path, file, r);
    return next(path.get('object') as NodePath, [key, ...keys]);
  }
  if (path.isIdentifier()) return resolveIdentifier(path, file, keys, r, next);
  const [key, ...rest] = keys;
  if (!keys.length) {
    return path.isFunction() ||
      path.isObjectExpression() ||
      path.isArrayExpression()
      ? [{ path, file }]
      : undefined;
  }
  if (path.isObjectExpression()) {
    if (typeof key === 'string')
      return objectField(path, file, key, rest, next, r.follower);
    const names = key ?? fieldNames(path, file, r.follower);
    if (!names) return;
    const values: Resolved = [];
    for (const name of names) {
      const field = objectField(path, file, name, rest, next, r.follower);
      if (!field) return;
      values.push(...field);
    }
    return values;
  }
  if (path.isArrayExpression()) return arrayItems(path, key, rest, next);
}

type Next = (value: NodePath, keys: Key[], file?: string) => Resolved;

function resolveIdentifier(
  path: NodePath<t.Identifier>,
  file: string,
  keys: Key[],
  r: Resolution,
  next: Next
): Resolved {
  const { name } = path.node;
  const binding = visibleBinding(path.scope, name);
  if (!binding) return name === 'undefined' ? [missing] : undefined;
  return resolveBinding(binding, file, keys, r, next);
}

function resolveBinding(
  binding: Binding,
  file: string,
  keys: Key[],
  r: Resolution,
  next: Next
): Resolved {
  if (--r.steps < 0) return;
  if (binding.kind === 'param') {
    return resolveParameter(binding, file, keys, r, next);
  }
  const declaration = binding.path;
  // import { labels } from './labels', which Babel never counts as constant
  if (declaration.isImportSpecifier()) {
    if (binding.constantViolations.length) return;
    if (keys.length && !isReadOnlyTable(binding)) return;
    const found = findImportedBinding(declaration, file, r.follower);
    return found && resolveBinding(found.binding, found.file, keys, r, next);
  }
  if (!binding.constant) return;
  if (declaration.isFunctionDeclaration()) {
    return keys.length ? undefined : [{ path: declaration, file }];
  }
  if (!declaration.isVariableDeclarator()) return;
  const patternKeys = getPatternKeys(
    declaration.get('id'),
    binding.identifier.name
  );
  if (!patternKeys) return;
  const init = declaration.get('init');
  if (init.node) {
    const value = unwrap(init.node);
    if (
      (t.isObjectExpression(value) || t.isArrayExpression(value)) &&
      !isReadOnlyTable(binding)
    )
      return;
    return next(init as NodePath, [...patternKeys, ...keys], file);
  }
  // for (const { label } of columns)
  const loop = declaration.parentPath.parentPath;
  if (loop?.isForOfStatement() && loop.node.left === declaration.parent) {
    return next(loop.get('right'), [undefined, ...patternKeys, ...keys], file);
  }
}

function resolveParameter(
  binding: Binding,
  file: string,
  keys: Key[],
  r: Resolution,
  next: Next
): Resolved {
  const fn = binding.path.parentPath;
  const patternKeys = getPatternKeys(binding.path, binding.identifier.name);
  if (!fn?.isFunction() || !patternKeys || !binding.constant) return;
  // items.map((item) => ...)
  const call = fn.parentPath;
  if (
    call.isCallExpression() &&
    call.node.arguments[0] === fn.node &&
    fn.node.params[0] === binding.path.node
  ) {
    const method = call.get('callee');
    if (
      method.isMemberExpression() &&
      iterationMethods.has(staticKey(method) ?? '')
    ) {
      return next(
        method.get('object'),
        [undefined, ...patternKeys, ...keys],
        file
      );
    }
  }
  // A table argument of the call that passed the tag.
  if (!keys.length) return;
  const value = siteValue(binding, r.site);
  if (value) return value === missing ? [missing] : next(value, keys, file);
}

/** What the call that passed the tag into its function gives `binding`. */
function siteValue(
  binding: Binding,
  site: CallSite | undefined
): NodePath | typeof missing | undefined {
  const fn = binding.path.parentPath;
  if (!site || fn?.node !== site.fn || !fn.isFunction() || !binding.constant)
    return;
  const patternKeys = getPatternKeys(binding.path, binding.identifier.name);
  const index = fn.node.params
    .filter((param) => !t.isIdentifier(param, { name: 'this' }))
    .indexOf(binding.path.node as t.Function['params'][number]);
  if (!patternKeys || patternKeys.length > 1 || index < 0) return;
  const [field] = patternKeys;
  const { call } = site;
  if (call.isJSXOpeningElement()) {
    if (index !== 0 || field === undefined) return;
    let attribute: NodePath<t.JSXAttribute> | undefined;
    for (const a of call.get('attributes')) {
      if (!a.isJSXAttribute()) return;
      if (t.isJSXIdentifier(a.node.name, { name: field })) attribute = a;
    }
    if (!attribute) return missing;
    const value = attribute.get('value');
    if (value.isStringLiteral()) return value;
    if (value.isJSXExpressionContainer()) {
      const expression = value.get('expression');
      return expression.isExpression() ? expression : undefined;
    }
    return;
  }
  let argument: NodePath | undefined;
  const args = call.get('arguments') as NodePath[];
  for (const [i, arg] of args.entries()) {
    if (arg.isSpreadElement()) return;
    if (i === index) argument = arg;
  }
  if (!argument) return missing;
  if (field === undefined) return argument;
  if (!argument.isObjectExpression()) return;
  const property = findField(argument, field);
  if (property === null) return missing;
  return property?.isObjectProperty() ? property.get('value') : undefined;
}

/**
 * The property that sets `name` in `object`, null when none does, or
 * undefined when a spread or a later computed key hides it.
 */
function findField(
  object: NodePath<t.ObjectExpression>,
  name: string,
  file?: string,
  follower?: HelperFollower
): NodePath | null | undefined {
  const properties = object.get('properties');
  if (properties.some((p) => p.isSpreadElement())) return;
  for (const property of properties.reverse()) {
    const key = propertyName(property, file, follower);
    if (key === undefined) return;
    if (key === name) return property;
  }
  return null;
}

function objectField(
  object: NodePath<t.ObjectExpression>,
  file: string,
  name: string,
  keys: Key[],
  next: Next,
  follower: HelperFollower
): Resolved {
  const property = findField(object, name, file, follower);
  if (property === null) return [missing];
  if (property?.isObjectMethod()) {
    return property.node.kind === 'method' && !keys.length
      ? [{ path: property, file }]
      : undefined;
  }
  if (!property?.isObjectProperty()) return;
  return next(property.get('value') as NodePath, keys);
}

/** The names an object literal has, or undefined when a spread or computed key hides them. */
function fieldNames(
  object: NodePath<t.ObjectExpression>,
  file: string,
  follower: HelperFollower
): Set<string> | undefined {
  const names = new Set<string>();
  for (const property of object.get('properties')) {
    const name = propertyName(property, file, follower);
    if (name === undefined) return;
    names.add(name);
  }
  return names;
}

function arrayItems(
  array: NodePath<t.ArrayExpression>,
  key: Key,
  keys: Key[],
  next: Next
): Resolved {
  const items = array.get('elements') as NodePath<t.Node | null>[];
  if (items.some((item) => item.isSpreadElement())) return;
  const values: Resolved = [];
  const add = (item: NodePath<t.Node | null> | undefined) => {
    const value: Resolved = item?.node
      ? next(item as NodePath, keys)
      : [missing];
    if (value) values.push(...value);
    return !!value;
  };
  if (key === undefined) return items.every(add) ? values : undefined;
  for (const name of typeof key === 'string' ? [key] : key) {
    const index = Number(name);
    if (!Number.isInteger(index) || index < 0 || String(index) !== name) return;
    if (!add(items[index])) return;
  }
  return values;
}

/** The key a member expression reads: its name, or the names its key can be. */
function memberKey(
  member: NodePath<t.MemberExpression | t.OptionalMemberExpression>,
  file: string,
  r: Resolution
): Key {
  const name = staticKey(member);
  if (name !== undefined) return name;
  const key = member.get('property') as NodePath;
  return resolveKeys(key, file, r.site, r.follower);
}

/**
 * The names a computed key can be, read from the code without types: a
 * literal, a constant, a literal union it is declared with, or what the call
 * that passed the tag gives it. Undefined when it can be any key.
 */
export function resolveKeys(
  key: NodePath,
  file: string,
  site: CallSite | undefined,
  follower: HelperFollower | undefined
): Set<string> | undefined {
  while (isTypeWrapper(key.node)) key = key.get('expression') as NodePath;
  const literal = literalKey(key.node);
  if (literal !== undefined) return new Set([literal]);
  if (!key.isIdentifier()) return;
  let binding = visibleBinding(key.scope, key.node.name);
  if (binding?.kind === 'param') {
    const value = siteValue(binding, site);
    if (value === missing) return new Set();
    if (value) return resolveKeys(value, file, undefined, follower);
  }
  if (follower && binding?.path.isImportSpecifier()) {
    binding = findImportedBinding(binding.path, file, follower)?.binding;
  }
  if (!binding) return;
  const { path } = binding;
  const init = path.isVariableDeclarator() ? path.node.init : undefined;
  const value = init && binding.constant ? literalKey(unwrap(init)) : undefined;
  if (value !== undefined) return new Set([value]);
  const annotation = binding.identifier.typeAnnotation;
  if (t.isTSTypeAnnotation(annotation)) {
    return typeKeys(annotation.typeAnnotation, path, new Set());
  }
}

/** The names a literal union type, or a local alias of one, allows. */
function typeKeys(
  type: t.TSType,
  from: NodePath,
  seen: Set<t.Node>
): Set<string> | undefined {
  if (t.isTSLiteralType(type)) {
    const name = literalKey(type.literal);
    return name === undefined ? undefined : new Set([name]);
  }
  if (t.isTSUndefinedKeyword(type) || t.isTSNullKeyword(type)) {
    return new Set();
  }
  if (t.isTSUnionType(type)) {
    const names = new Set<string>();
    for (const member of type.types) {
      const keys = typeKeys(member, from, seen);
      if (!keys) return;
      for (const name of keys) names.add(name);
    }
    return names;
  }
  if (
    !t.isTSTypeReference(type) ||
    type.typeParameters ||
    !t.isIdentifier(type.typeName)
  )
    return;
  const alias = findTypeAlias(from, type.typeName.name);
  if (!alias || seen.has(alias.node)) return;
  seen.add(alias.node);
  return typeKeys(alias.node.typeAnnotation, alias, seen);
}

/** The innermost `type name = ...` declared in a block around `from`. */
function findTypeAlias(
  from: NodePath,
  name: string
): NodePath<t.TSTypeAliasDeclaration> | undefined {
  for (let block = from.parentPath; block; block = block.parentPath) {
    if (!block.isProgram() && !block.isBlockStatement()) continue;
    for (const statement of block.get('body') as NodePath[]) {
      const declaration = statement.isExportNamedDeclaration()
        ? statement.get('declaration')
        : statement;
      if (
        declaration.isTSTypeAliasDeclaration() &&
        declaration.node.id.name === name
      )
        return declaration;
    }
  }
}

function literalKey(node: t.Node): string | undefined {
  if (t.isStringLiteral(node)) return node.value;
  if (t.isNumericLiteral(node)) return String(node.value);
  if (t.isTemplateLiteral(node) && !node.expressions.length) {
    return node.quasis[0]?.value.cooked ?? undefined;
  }
}

function staticKey(
  member: NodePath<t.MemberExpression | t.OptionalMemberExpression>
): string | undefined {
  const { property, computed } = member.node;
  if (!computed && t.isIdentifier(property)) return property.name;
  return computed ? literalKey(property) : undefined;
}

/** A field's name; with `file`, also a computed key that holds one constant. */
function propertyName(
  property: NodePath,
  file?: string,
  follower?: HelperFollower
): string | undefined {
  if (!property.isObjectProperty() && !property.isObjectMethod()) return;
  const { key, computed } = property.node;
  if (computed && file && literalKey(key) === undefined) {
    const keyPath = property.get('key') as NodePath;
    const names = resolveKeys(keyPath, file, undefined, follower);
    return names?.size === 1 ? [...names][0] : undefined;
  }
  const name = !computed && t.isIdentifier(key) ? key.name : literalKey(key);
  // A literal __proto__ sets the prototype instead of a field.
  if (name === '__proto__' && !computed) return;
  return name;
}

/** The keys from `pattern` down to the binding `name`, as in `{ a: { b: name } }`. */
function getPatternKeys(pattern: NodePath, name: string): string[] | undefined {
  if (pattern.isIdentifier())
    return pattern.node.name === name ? [] : undefined;
  if (!pattern.isObjectPattern()) return;
  for (const property of pattern.get('properties')) {
    if (!property.isObjectProperty()) continue;
    const keys = getPatternKeys(property.get('value') as NodePath, name);
    if (!keys) continue;
    const key = propertyName(property);
    return key === undefined ? undefined : [key, ...keys];
  }
}

function unwrap(node: t.Node): t.Node {
  while (isTypeWrapper(node)) node = (node as t.TSAsExpression).expression;
  return node;
}

const readOnlyTables = new WeakMap<Binding, boolean>();

/**
 * Whether every use of a table reads it: no assignment to its members, no
 * mutating method, and no use that hands the table itself elsewhere.
 */
function isReadOnlyTable(binding: Binding): boolean {
  const cached = readOnlyTables.get(binding);
  if (cached !== undefined) return cached;
  readOnlyTables.set(binding, false);
  const readOnly = binding.referencePaths.every(isTableRead);
  readOnlyTables.set(binding, readOnly);
  return readOnly;
}

function isTableRead(ref: NodePath): boolean {
  if (isTypeReference(ref) || ref.isExportDeclaration()) return true;
  let use = ref;
  for (;;) {
    const parent = use.parentPath;
    if (
      parent &&
      (isTypeWrapper(parent.node) ||
        ((parent.isMemberExpression() || parent.isOptionalMemberExpression()) &&
          parent.node.object === use.node))
    ) {
      use = parent;
      continue;
    }
    break;
  }
  const parent = use.parentPath;
  if (!parent) return false;
  if (
    (parent.isCallExpression() || parent.isOptionalCallExpression()) &&
    parent.node.callee === use.node
  ) {
    return !(
      (use.isMemberExpression() || use.isOptionalMemberExpression()) &&
      mutatingMethods.has(staticKey(use) ?? '')
    );
  }
  if (use !== ref) {
    return !(
      parent.isUpdateExpression() ||
      parent.isUnaryExpression({ operator: 'delete' }) ||
      parent.isArrayPattern() ||
      parent.isRestElement() ||
      (parent.isObjectProperty() && parent.parentPath.isObjectPattern()) ||
      ((parent.isAssignmentExpression() ||
        parent.isAssignmentPattern() ||
        parent.isForXStatement()) &&
        parent.node.left === use.node)
    );
  }
  if (
    parent.isExportSpecifier() ||
    parent.isExportDefaultDeclaration() ||
    (parent.isForOfStatement() && parent.node.right === use.node)
  ) {
    return true;
  }
  // Object.keys(table), Object.values(table), Object.entries(table)
  const callee = parent.isCallExpression() ? parent.get('callee') : undefined;
  if (
    callee?.isMemberExpression() &&
    t.isIdentifier(callee.node.object, { name: 'Object' }) &&
    !callee.scope.getBinding('Object') &&
    ['keys', 'values', 'entries'].includes(staticKey(callee) ?? '')
  ) {
    return true;
  }
  if (parent.isVariableDeclarator() && parent.node.init === use.node) {
    const { id } = parent.node;
    if (t.isObjectPattern(id)) return true;
    const alias = t.isIdentifier(id) && parent.scope.getBinding(id.name);
    return !!alias && alias.constant && isReadOnlyTable(alias);
  }
  return false;
}

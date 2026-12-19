import type { Binding, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { isTypeReference, visibleBinding } from './followHelpers.js';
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

type Resolution = { site: CallSite | undefined; steps: number };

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
  site: CallSite | undefined
): { fns: FunctionValue[]; mayMiss: boolean } | undefined {
  const values = resolveValues(callee, file, [], { site, steps: maxSteps });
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
    const key = memberKey(path, r);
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
      return objectField(path, file, key, rest, next);
    const names = key ?? fieldNames(path, file, next);
    if (!names) return;
    const values: Resolved = [];
    for (const name of names) {
      const field = objectField(path, file, name, rest, next);
      if (!field) return;
      values.push(...field);
    }
    return values;
  }
  if (path.isArrayExpression()) return arrayItems(path, file, key, rest, next);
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
  if (binding.kind === 'param') return resolveParameter(binding, keys, r, next);
  if (!binding.constant) return;
  const declaration = binding.path;
  if (declaration.isFunctionDeclaration()) {
    return keys.length ? undefined : [{ path: declaration, file }];
  }
  if (!declaration.isVariableDeclarator()) return;
  const patternKeys = getPatternKeys(declaration.get('id'), name);
  if (!patternKeys) return;
  const init = declaration.get('init');
  if (init.node) {
    const value = unwrap(init.node);
    if (
      (t.isObjectExpression(value) || t.isArrayExpression(value)) &&
      !isReadOnlyTable(binding)
    )
      return;
    return next(init as NodePath, [...patternKeys, ...keys]);
  }
  // for (const { label } of columns)
  const loop = declaration.parentPath.parentPath;
  if (loop?.isForOfStatement() && loop.node.left === declaration.parent) {
    return next(loop.get('right'), [undefined, ...patternKeys, ...keys]);
  }
}

function resolveParameter(
  binding: Binding,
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
      return next(method.get('object'), [undefined, ...patternKeys, ...keys]);
    }
  }
  // A table argument of the call that passed the tag.
  if (!keys.length) return;
  const value = siteValue(binding, r.site);
  if (value) return value === missing ? [missing] : next(value, keys);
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
    const attributes = call.get('attributes');
    const attribute = [...attributes]
      .reverse()
      .find(
        (a) =>
          !a.isJSXAttribute() || t.isJSXIdentifier(a.node.name, { name: field })
      );
    if (!attribute?.isJSXAttribute()) return attribute ? undefined : missing;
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
  const property = argument
    .get('properties')
    .reverse()
    .find((p) => {
      const name = propertyName(p);
      return name === undefined || name === field;
    });
  if (!property?.isObjectProperty()) return property ? undefined : missing;
  return property.get('value');
}

function objectField(
  object: NodePath<t.ObjectExpression>,
  file: string,
  name: string,
  keys: Key[],
  next: Next
): Resolved {
  const values: Resolved = [];
  for (const property of object.get('properties').reverse()) {
    if (property.isSpreadElement()) {
      const spread = next(property.get('argument'), [name, ...keys]);
      if (!spread) return;
      const present = spread.filter((value) => value !== missing);
      values.push(...present);
      if (present.length === spread.length) return values;
      continue;
    }
    const key = propertyName(property);
    if (key === undefined) return;
    if (key !== name) continue;
    if (property.isObjectMethod()) {
      return property.node.kind === 'method' && !keys.length
        ? [...values, { path: property, file }]
        : undefined;
    }
    if (!property.isObjectProperty()) return;
    const value = next(property.get('value') as NodePath, keys);
    return value && [...values, ...value];
  }
  return [...values, missing];
}

/** The names an object literal has, including those its spreads write. */
function fieldNames(
  object: NodePath<t.ObjectExpression>,
  file: string,
  next: Next
): Set<string> | undefined {
  const names = new Set<string>();
  for (const property of object.get('properties')) {
    if (!property.isSpreadElement()) {
      const name = propertyName(property);
      if (name === undefined) return;
      names.add(name);
      continue;
    }
    for (const value of next(property.get('argument'), [], file) ?? [
      undefined,
    ]) {
      if (value === missing) continue;
      if (!value?.path.isObjectExpression()) return;
      const spread = fieldNames(value.path, value.file, next);
      if (!spread) return;
      for (const name of spread) names.add(name);
    }
  }
  return names;
}

type Item = { path: NodePath; file: string; spread: boolean } | null;

/** The items of an array literal, with the spreads of local array literals expanded. */
function arrayElements(
  array: NodePath<t.ArrayExpression>,
  file: string,
  next: Next
): Item[] {
  const items: Item[] = [];
  for (const element of array.get('elements')) {
    if (!element.node) {
      items.push(null);
      continue;
    }
    if (!element.isSpreadElement()) {
      items.push({ path: element as NodePath, file, spread: false });
      continue;
    }
    const argument = element.get('argument');
    const [spread, other] = next(argument, [], file) ?? [];
    if (
      spread &&
      spread !== missing &&
      !other &&
      spread.path.isArrayExpression()
    ) {
      items.push(...arrayElements(spread.path, spread.file, next));
    } else items.push({ path: argument, file, spread: true });
  }
  return items;
}

function arrayItems(
  array: NodePath<t.ArrayExpression>,
  file: string,
  key: Key,
  keys: Key[],
  next: Next
): Resolved {
  const items = arrayElements(array, file, next);
  const values: Resolved = [];
  const add = (item: Item) => {
    const value: Resolved = !item
      ? [missing]
      : item.spread
        ? next(item.path, [undefined, ...keys], item.file)
        : next(item.path, keys, item.file);
    if (value) values.push(...value);
    return !!value;
  };
  if (key === undefined) return items.every(add) ? values : undefined;
  for (const name of typeof key === 'string' ? [key] : key) {
    const index = Number(name);
    if (!Number.isInteger(index) || index < 0 || String(index) !== name) return;
    const prefix = items.slice(0, index + 1);
    if (prefix.some((item) => item?.spread)) return;
    if (!add(items[index] ?? null)) return;
  }
  return values;
}

/** The key a member expression reads: its name, or the names its key can be. */
function memberKey(
  member: NodePath<t.MemberExpression | t.OptionalMemberExpression>,
  r: Resolution
): Key {
  const name = staticKey(member);
  if (name !== undefined) return name;
  return resolveKeys(member.get('property') as NodePath, r.site);
}

/**
 * The names a computed key can be, read from the code without types: a
 * literal, a constant, a literal union it is declared with, or what the call
 * that passed the tag gives it. Undefined when it can be any key.
 */
export function resolveKeys(
  key: NodePath,
  site: CallSite | undefined
): Set<string> | undefined {
  while (isTypeWrapper(key.node)) key = key.get('expression') as NodePath;
  const literal = literalKey(key.node);
  if (literal !== undefined) return new Set([literal]);
  if (!key.isIdentifier()) return;
  const binding = visibleBinding(key.scope, key.node.name);
  if (!binding) return;
  if (binding.kind === 'param') {
    const value = siteValue(binding, site);
    if (value === missing) return new Set();
    if (value) return resolveKeys(value, undefined);
  }
  const { path } = binding;
  const init = path.isVariableDeclarator() ? path.node.init : undefined;
  const value = init && binding.constant ? literalKey(unwrap(init)) : undefined;
  if (value !== undefined) return new Set([value]);
  const annotation = binding.identifier.typeAnnotation;
  if (t.isTSTypeAnnotation(annotation)) {
    return typeKeys(annotation.typeAnnotation, key, new Set());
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

function propertyName(property: NodePath): string | undefined {
  if (!property.isObjectProperty() && !property.isObjectMethod()) return;
  const { key, computed } = property.node;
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
    parent.isSpreadElement() ||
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

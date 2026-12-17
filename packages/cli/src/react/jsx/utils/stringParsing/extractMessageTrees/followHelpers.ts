import nodePath from 'node:path';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import type { Binding, NodePath, Scope } from '@babel/traverse';
import * as t from '@babel/types';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import type { MessageTreeHashMetadata } from 'generaltranslation/id';
import type { ParsingConfigOptions } from '../../../../../types/parsing.js';
import { getStringVariants } from '../../typeChecker.js';
import { resolveImportPath } from '../../resolveImportPath.js';
import {
  captureReads,
  readSourceFile,
  replayReads,
  type RecordedRead,
} from '../../crossFileReads.js';
import { getSourceParserPlugins } from '../../sourceParserPlugins.js';
import type { TagContext } from './followTags.js';
import { getImportedName } from './imports.js';
import type { TagOptions } from './types.js';

// Handle CommonJS/ESM interop
const traverse = traverseModule.default || traverseModule;

/** A parameter of a function that receives a useGT() or getGT() tag. */
type FollowedParameter = {
  binding: Binding;
  /** The property path to the tag in the parameter's value, empty for the tag itself. */
  keys: string[];
  /** The function, whose returns are not followed back to all of its calls. */
  fn: t.Function;
  options: TagOptions | undefined;
  /** The file the options are written in. */
  optionsFile: string;
  /** The file the function is written in. */
  file: string;
  calls: TagContext['calls'];
  rows: TagContext['rows'];
  budget: TagContext['budget'];
};

/**
 * State of one extraction run for following a useGT() or getGT() tag into
 * the functions it is passed to, also in other files.
 */
export type HelperFollower = {
  /** Manifest scans resolve GT re-exports in separately parsed helper bodies too. */
  normalizeImports?: (file: string, ast: t.File) => void;
  parsingOptions: ParsingConfigOptions;
  resolvedImports: Map<string, string | null>;
  /** The names each file exports, which decide whether to traverse it. */
  exportSummaries: Map<string, ExportSummary | null>;
  /** Recently traversed files, bounded because a traversed file is large. */
  programs: Map<string, NodePath<t.Program> | null>;
  /** Option keys followed per parameter, keyed by file and position. */
  followed: Map<string, Set<string>>;
  importedFunctions: Map<string, ImportedFunction>;
  /** Parameters whose uses are extracted once their file's types load. */
  pending: FollowedParameter[];
  /** Templates extracted by file, position and options key across calls to a helper. */
  extracted: Set<string>;
  /** What parsing each file read, which every later scan that uses the parse reads again. */
  fileReads: Map<string, RecordedRead[]>;
  /** Receives each file a function could not be followed into, more than once when it is read again: its messages are missing from the updates. */
  skippedFiles: string[];
};

type ExportSummary = { names: Set<string>; stars: string[] };

type ImportedFunction = {
  found: FoundFunction;
  /** The files finding the function could not read, which every caller names. */
  skippedFiles: string[];
  /** What finding the function read, which every caller reads again. */
  reads: RecordedRead[];
};

const maxCachedPrograms = 8;

export function createHelperFollower(
  parsingOptions: ParsingConfigOptions,
  skippedFiles: string[]
): HelperFollower {
  return {
    parsingOptions,
    skippedFiles,
    resolvedImports: new Map(),
    exportSummaries: new Map(),
    programs: new Map(),
    followed: new Map(),
    importedFunctions: new Map(),
    pending: [],
    extracted: new Set(),
    fileReads: new Map(),
  };
}

/** `reassigned` is set when the name may later hold another function. */
type FoundFunction = {
  fn: NodePath<t.Function>;
  file: string;
  reassigned?: boolean;
};

/** Key of a tag that is not configured, which a helper can still configure. */
export const unconfiguredTagKey = 'unconfigured';

/** Key of a configured tag, equal whatever order its options are written in. */
export function getConfiguredTagKey(metadata: MessageTreeHashMetadata): string {
  return `configured:${JSON.stringify(
    Object.entries(metadata).sort(([a], [b]) => (a < b ? -1 : 1))
  )}`;
}

/** A known miss records the keys left to read and whether the field was absent, since spreading an explicit undefined still overwrites it. */
type Candidate = NodePath | { remaining: number; absent?: true } | undefined;

export type HelperCall =
  | NodePath<t.CallExpression | t.OptionalCallExpression>
  | NodePath<t.JSXOpeningElement>;

type Resolve = (value: NodePath, keys: (string | undefined)[]) => Candidate[];

/** A lookup of the values a callee can be, which sets `partial` when this file may not show them all. */
type Search = TagContext & {
  partial: boolean;
  mode?: 'key' | 'presence' | 'default';
  split?:
    | {
        fn: t.Function;
        calls: HelperCall[];
      }
    | { lookup: t.Node; rows: (string | null)[] };
};

/**
 * Queues the parameter of each function that `call` passes `arg`, which holds
 * a tag at `keys`, to. Returns false when one cannot be found statically.
 */
export function followTagArgument(
  call: NodePath,
  arg: t.Node,
  keys: string[],
  options: TagOptions | undefined,
  context: TagContext & { follower: HelperFollower },
  /** Parses `options` into a key, or reports them and returns undefined. */
  getOptionsKey: () => string | undefined
): boolean {
  if (
    !call.isCallExpression() &&
    !call.isOptionalCallExpression() &&
    !call.isJSXOpeningElement()
  ) {
    return false;
  }
  const { follower, budget } = context;
  const file = context.config.file;
  const optionsFile = context.optionsFile ?? file;
  const jsx = call.isJSXOpeningElement();
  const index = jsx ? 0 : getArgumentIndex(call, arg, budget);
  if (index === undefined) return budget.left < 0;
  const callee = (jsx ? call.get('name') : call.get('callee')) as NodePath;
  if (
    jsx &&
    (!callee.isJSXIdentifier() || t.react.isCompatTag(callee.node.name))
  )
    return false;
  const binding =
    callee.isIdentifier() || callee.isJSXIdentifier()
      ? call.scope.getBinding(callee.node.name)
      : undefined;
  const found = findCallee(binding, file, follower);
  const search: Search = { ...context, partial: false };
  const functions: FoundFunction[] = found
    ? [found]
    : resolveLocalValues(callee, [], search).flatMap((value) =>
        value && 'node' in value && value.isFunction()
          ? [{ fn: value, file }]
          : []
      );
  if (!functions.length) return budget.left < 0;
  let followable = !search.partial;
  let key: string | undefined;
  for (const { fn, file: fnFile, reassigned } of functions) {
    const param = getParameter(fn, index);
    const bound = param === null ? [] : param && bindPattern(param, keys);
    // A function can also read the tag through `arguments`, which is not followed.
    followable &&= !!bound && !reassigned && !readsArguments(fn);
    let calls = fnFile === file ? context.calls : undefined;
    // Even a single-argument helper can return its tag to one specific caller.
    if (fnFile === file) {
      budget.left -= (calls?.size ?? 0) + 1;
      if (budget.left < 0) return true;
      calls = new Map(calls).set(fn.node, call);
    }
    const rows = fnFile === file ? context.rows : undefined;
    const sites = JSON.stringify([
      calls && [...calls.values()].map((site) => site.node.start),
      rows && [...rows].map(([lookup, key]) => [lookup.start, key]),
    ]);
    for (const [paramBinding, rest] of bound ?? []) {
      key ??= getOptionsKey();
      if (key === undefined) return true;
      const paramKey = `${toPathKey(fnFile)}\0${paramBinding.identifier.start}\0${JSON.stringify(rest)}\0${sites}`;
      const followedOptions = follower.followed.get(paramKey) ?? new Set();
      if (followedOptions.has(key)) continue;
      followedOptions.add(key);
      follower.followed.set(paramKey, followedOptions);
      follower.pending.push({
        binding: paramBinding,
        keys: rest,
        fn: fn.node,
        options,
        optionsFile,
        file: fnFile,
        calls,
        rows,
        budget,
      });
    }
  }
  return followable;
}

function findCallee(
  binding: Binding | undefined,
  file: string,
  follower: HelperFollower
): FoundFunction | undefined {
  const key = getImportKey(binding, file, follower);
  const find = () =>
    findBindingFunction(binding, file, follower, new Set<string>());
  if (!key) return find();
  const imported = follower.importedFunctions.get(key);
  if (imported) {
    replayReads(imported.reads);
    follower.skippedFiles.push(...imported.skippedFiles);
    return imported.found;
  }
  const skippedBefore = follower.skippedFiles.length;
  const { value: found, reads } = captureReads(find);
  if (found) {
    follower.importedFunctions.set(key, {
      found,
      skippedFiles: follower.skippedFiles.slice(skippedBefore),
      reads,
    });
  }
  return found;
}

function wrappedExpression(path: NodePath): NodePath | undefined {
  if (
    path.isTSAsExpression() ||
    path.isTSSatisfiesExpression() ||
    path.isTSNonNullExpression() ||
    path.isTSTypeAssertion() ||
    path.isParenthesizedExpression()
  ) {
    return path.get('expression') as NodePath;
  }
}

function localLiteral(
  path: NodePath,
  budget: TagContext['budget']
): NodePath<t.ArrayExpression> | NodePath<t.ObjectExpression> | undefined {
  const seen = new Set<t.Node>();
  const keys: string[] = [];
  while (!seen.has(path.node) && --budget.left >= 0) {
    seen.add(path.node);
    if (path.isArrayExpression() || path.isObjectExpression()) {
      const key = keys.pop();
      if (key === undefined) return path;
      if (!path.isObjectExpression()) return;
      const field = path
        .get('properties')
        .reverse()
        .find((property) => {
          const name = getFieldName(property);
          return name == null || name === key;
        });
      if (!field?.isObjectProperty() || getFieldName(field) !== key) return;
      path = field.get('value') as NodePath;
    } else if (path.isMemberExpression() || path.isOptionalMemberExpression()) {
      const key = getKeyName(
        path.get('property') as NodePath,
        path.node.computed
      );
      if (key === undefined) return;
      keys.push(key);
      path = path.get('object') as NodePath;
    } else if (path.isIdentifier()) {
      const binding = path.scope.getBinding(path.node.name);
      if (
        !binding?.constant ||
        !binding.path.isVariableDeclarator() ||
        binding.path.node.id !== binding.identifier ||
        !binding.path.node.init
      )
        return;
      path = binding.path.get('init') as NodePath;
    } else {
      const expression = wrappedExpression(path);
      if (!expression) return;
      path = expression;
    }
  }
}

/** A spread left in the sequence has unknown length, while a hole still takes one position. */
function* positions(
  items: NodePath[],
  budget: TagContext['budget'],
  seen = new Set<t.Node>()
): Generator<NodePath> {
  for (const item of items) {
    if (--budget.left < 0) return;
    if (item.isSpreadElement()) {
      const array = localLiteral(item.get('argument'), budget);
      if (array?.isArrayExpression() && !seen.has(array.node)) {
        seen.add(array.node);
        yield* positions(array.get('elements') as NodePath[], budget, seen);
        seen.delete(array.node);
        continue;
      }
    }
    yield item;
  }
}

function getArgumentIndex(
  call: NodePath<t.CallExpression | t.OptionalCallExpression>,
  arg: t.Node,
  budget: TagContext['budget']
): number | undefined {
  let index = 0;
  for (const item of positions(call.get('arguments') as NodePath[], budget)) {
    if (item.node === arg) return index;
    if (item.isSpreadElement()) return;
    index++;
  }
}

/** An unknown spread can shift later items to the right, never to the left. */
function resolvePosition(
  items: NodePath[],
  index: number | undefined,
  keys: (string | undefined)[],
  search: Search,
  resolve: Resolve
): Candidate[] {
  const values: Candidate[] = [];
  let earliest = 0;
  let shifted = false;
  for (const item of positions(items, search.budget)) {
    if (item.isSpreadElement()) {
      shifted = true;
      search.partial = true;
      values.push(...resolve(item.get('argument'), [undefined, ...keys]));
      continue;
    }
    if (index === undefined || shifted || earliest === index) {
      if (item.node) values.push(...resolve(item, keys));
      else values.push({ remaining: keys.length });
    }
    if (earliest === index) return values;
    earliest++;
  }
  if (index !== undefined) values.push({ remaining: keys.length });
  return values;
}

/**
 * The parameter that receives the argument at `index`, null when the function
 * declares none there, or undefined when a rest parameter hides it.
 */
function getParameter(
  fn: NodePath<t.Function>,
  index: number
): NodePath | null | undefined {
  const params = fn
    .get('params')
    .filter((param) => !param.isIdentifier({ name: 'this' }));
  for (const param of params.slice(0, index + 1)) {
    if (param.isRestElement()) return;
  }
  return params[index] ?? null;
}

export function getKeyName(
  key: NodePath,
  computed: boolean
): string | undefined {
  if (!computed && key.isIdentifier()) return key.node.name;
  if (key.isStringLiteral() || key.isNumericLiteral())
    return String(key.node.value);
  if (computed) {
    const expression = wrappedExpression(key.resolve()) ?? key;
    const { confident, value } = expression.evaluate();
    if (confident && (typeof value === 'string' || typeof value === 'number'))
      return String(value);
  }
}

/** A null result means a rest binding excludes the key being read. */
function getPatternKeys(
  pattern: NodePath,
  name: string,
  /** A key read from the binding, or the path to a tag in the supplied value. */
  read?: string | string[]
): string[] | null | undefined {
  if (pattern.isAssignmentPattern())
    return getPatternKeys(pattern.get('left'), name, read);
  if (pattern.isRestElement())
    return getPatternKeys(pattern.get('argument'), name);
  if (pattern.isIdentifier())
    return pattern.node.name === name ? [] : undefined;
  if (!pattern.isObjectPattern()) return;
  const properties = pattern.get('properties');
  for (const property of properties) {
    const value = property.isObjectProperty()
      ? property.get('value')
      : property;
    if (Array.isArray(read) && property.isObjectProperty()) {
      const key = getFieldName(property);
      if (
        key != null &&
        key !== read[0] &&
        t.getBindingIdentifiers(value.node)[name]
      )
        return null;
    }
    const keys = getPatternKeys(
      value,
      name,
      Array.isArray(read) ? read.slice(1) : read
    );
    if (keys === undefined) continue;
    if (!keys) return null;
    if (property.isRestElement()) {
      const key = Array.isArray(read) ? read[0] : read;
      return key !== undefined &&
        properties.some(
          (other) => other.isObjectProperty() && getFieldName(other) === key
        )
        ? null
        : keys;
    }
    const key = getFieldName(property);
    return key == null ? undefined : [key, ...keys];
  }
}

/**
 * The bindings `pattern` gives the value that holds a tag at `keys`, each with
 * the path to the tag that remains, or undefined when it destructures the tag.
 */
export function bindPattern(
  pattern: NodePath,
  keys: string[]
): [Binding, string[]][] | undefined {
  const bound: [Binding, string[]][] = [];
  for (const name of Object.keys(t.getBindingIdentifiers(pattern.node))) {
    const path = getPatternKeys(pattern, name, keys);
    if (path === null) continue;
    const binding = pattern.scope.getBinding(name);
    if (!path || !binding) return;
    if (path.every((key, i) => key === keys[i])) {
      if (path.length > keys.length) return;
      bound.push([binding, keys.slice(path.length)]);
    }
  }
  return bound;
}

/** The binding of a function's name, which its calls reference. */
export function getFunctionBinding(fn: NodePath): Binding | undefined {
  const parent = fn.parentPath;
  const id = fn.isFunctionDeclaration()
    ? fn.node.id
    : parent?.isVariableDeclarator()
      ? parent.node.id
      : null;
  return t.isIdentifier(id) ? parent?.scope.getBinding(id.name) : undefined;
}

const arrayCallbackMethods = new Set([
  'map',
  'flatMap',
  'forEach',
  'filter',
  'find',
  'findLast',
  'some',
  'every',
]);

/**
 * The values at `keys` (undefined matches any key) of what `path` can be,
 * read from this file: functions, objects and arrays written here, through
 * variables, property reads, `for...of`, array callbacks, and the arguments
 * and JSX props a parameter receives. `seen` holds the nodes on this path.
 */
function resolveLocalValues(
  path: NodePath,
  keys: (string | undefined)[],
  search: Search,
  seen: ReadonlySet<t.Node> = new Set()
): Candidate[] {
  if (seen.has(path.node) || --search.budget.left < 0) return [];
  const [key, ...rest] = keys;
  const resolve = (value: NodePath, valueKeys = keys) => {
    const values = resolveLocalValues(
      value,
      valueKeys,
      search,
      new Set(seen).add(path.node)
    );
    // The argument's type can be narrower than the parameter's type.
    if (
      search.mode === 'key' &&
      !valueKeys.length &&
      (!values.length || values.includes(undefined))
    )
      return [value];
    return values;
  };
  const expression = wrappedExpression(path);
  if (expression) return resolve(expression);
  if (path.isMemberExpression() || path.isOptionalMemberExpression()) {
    const object = path.get('object') as NodePath;
    const property = path.get('property') as NodePath;
    const selected = search.rows?.get(path.node);
    if (selected === null) return [{ remaining: keys.length }];
    const name = selected ?? getKeyName(property, path.node.computed);
    if (name !== undefined) return resolve(object, [name, ...keys]);
    if (search.mode === 'key') return [path];
    const variants = lookupKeys(property, search);
    if (variants?.size === 1) return resolve(object, [...variants, ...keys]);
    const table = localLiteral(object, search.budget);
    let mayMiss = true;
    if (table?.isObjectExpression()) {
      const names = visibleFields(table.get('properties'), search.budget).map(
        getFieldName
      );
      if (names.every((key) => key != null)) {
        const rows = variants
          ? names.filter((key) => variants.has(key))
          : names;
        mayMiss = !variants || variants.size > rows.length;
        if (search.mode && !search.split) {
          search.split = {
            lookup: path.node,
            rows: mayMiss ? [...rows, null] : rows,
          };
        }
        if (rows.length < names.length) {
          const values = rows.flatMap((key) => resolve(object, [key, ...keys]));
          if (mayMiss) values.push({ remaining: keys.length });
          return values;
        }
      }
    }
    const values = resolve(object, [undefined, ...keys]);
    if (mayMiss) values.push({ remaining: keys.length });
    return values;
  }
  if (path.isIdentifier()) {
    const binding = path.scope.getBinding(path.node.name);
    if (!binding)
      return path.node.name === 'undefined'
        ? [{ remaining: keys.length }]
        : unknown(search);
    if (binding.kind === 'param') {
      const values = resolveParameterValues(binding, keys, search, resolve);
      return addDefaults(values, binding, keys, resolve);
    }
    const declaration = binding.path;
    const values = binding.constant ? [] : unknown(search);
    if (declaration.isFunctionDeclaration()) {
      return [...values, keys.length ? undefined : declaration];
    }
    if (!declaration.isVariableDeclarator()) return unknown(search);
    const keyPath = getPatternKeys(declaration.get('id'), path.node.name, key);
    if (!keyPath)
      return keyPath === null
        ? [{ remaining: rest.length, absent: true }]
        : unknown(search);
    const valueKeys = [...keyPath, ...keys];
    const init = declaration.get('init');
    const loop = declaration.parentPath.parentPath;
    // for (const { label } of columns)
    const resolved = init.node
      ? resolve(init as NodePath, valueKeys)
      : loop?.isForOfStatement() && loop.node.left === declaration.parent
        ? resolve(loop.get('right'), [undefined, ...valueKeys])
        : unknown(search);
    return addDefaults([...values, ...resolved], binding, keys, resolve);
  }
  if (!keys.length)
    return search.mode === 'key' ||
      search.mode === 'default' ||
      path.isFunction()
      ? [path]
      : unknown(search);
  if (path.isArrayExpression()) {
    return resolvePosition(
      path.get('elements') as NodePath[],
      key === undefined ? undefined : Number(key),
      rest,
      search,
      resolve
    );
  }
  // <Field label={...} /> reads like { label: ... }.
  if (!path.isObjectExpression() && !path.isJSXOpeningElement()) {
    return unknown(search);
  }
  const fields: NodePath[] = path.isObjectExpression()
    ? path.get('properties')
    : [
        ...path.get('attributes'),
        ...(path.parentPath as NodePath<t.JSXElement>).get('children'),
      ];
  return resolveFields(fields, keys, search, resolve);
}

/** A local call can supply a literal or a narrower key union than the helper declares. */
export function lookupKeys(
  property: NodePath,
  context: TagContext
): Set<string> | undefined {
  const keys = new Set<string>();
  const search: Search = { ...context, partial: false, mode: 'key' };
  const values = resolveLocalValues(property, [], search);
  const candidates =
    !values.length || values.includes(undefined) ? [property] : values;
  for (const value of candidates) {
    if (!value || !('node' in value)) return;
    const key = getKeyName(value, true);
    if (key !== undefined) {
      keys.add(key);
      continue;
    }
    const type = getStringVariants(
      context.config.file,
      value.node.start!,
      value.node.end!,
      { undefinedAsEmpty: false }
    );
    if (!('variants' in type) || !type.variants.length) return;
    for (const variant of type.variants) keys.add(variant);
  }
  return keys;
}

export function survivingTagContexts(
  field: NodePath,
  key: string,
  context: TagContext
): { contexts: TagContext[]; partial: boolean } {
  const source = field.isVariableDeclarator()
    ? (field.get('init') as NodePath)
    : undefined;
  const later = source ? [] : field.getAllNextSiblings();
  if (!source && !later.length) return { contexts: [context], partial: false };
  const contexts: TagContext[] = [];
  const pending = [context];
  let partial = false;
  for (let current = pending.pop(); current; current = pending.pop()) {
    const search: Search = {
      ...current,
      partial: false,
      mode: source ? 'default' : 'presence',
    };
    const writes = source
      ? resolveLocalValues(source, [key], search)
      : resolveFields([...later], [key], search, (value, keys) =>
          resolveLocalValues(value, keys, search)
        );
    // Writing undefined replaces an earlier spread field but activates a destructuring default.
    if (
      !writes.some((value) =>
        source
          ? !value || 'remaining' in value
          : value && 'remaining' in value && value.absent
      )
    )
      continue;
    partial ||= search.partial;
    const split = search.split;
    if (!split || writes.length === 1) {
      contexts.push(current);
    } else if ('lookup' in split) {
      for (const key of split.rows) {
        context.budget.left -= (current.rows?.size ?? 0) + 1;
        if (context.budget.left < 0) break;
        const rows = new Map(current.rows).set(split.lookup, key);
        pending.push({ ...current, rows });
      }
    } else {
      for (const call of split.calls) {
        context.budget.left -= (current.calls?.size ?? 0) + 1;
        if (context.budget.left < 0) break;
        const calls = new Map(current.calls).set(split.fn, call);
        pending.push({ ...current, calls });
      }
    }
  }
  return { contexts, partial };
}

function visibleFields(
  fields: NodePath[],
  budget: TagContext['budget']
): NodePath[] {
  const pending = [...fields];
  const seen = new Set<t.Node>();
  const names = new Set<string>();
  const visible: NodePath[] = [];
  for (
    let field = pending.pop();
    field && --budget.left >= 0;
    field = pending.pop()
  ) {
    if (field.isSpreadElement() || field.isJSXSpreadAttribute()) {
      const spread = localLiteral(field.get('argument') as NodePath, budget);
      if (spread?.isObjectExpression()) {
        if (seen.has(spread.node)) continue;
        seen.add(spread.node);
        for (const member of spread.get('properties')) pending.push(member);
        continue;
      }
    }
    const name = getFieldName(field);
    if (name != null) {
      if (names.has(name)) continue;
      names.add(name);
    }
    visible.push(field);
  }
  return visible.reverse();
}

function resolveFields(
  fields: NodePath[],
  keys: (string | undefined)[],
  search: Search,
  resolve: Resolve
): Candidate[] {
  const [key, ...rest] = keys;
  const values: Candidate[] = [];
  for (const field of key === undefined
    ? visibleFields(fields, search.budget)
    : fields.reverse()) {
    if (field.isSpreadElement() || field.isJSXSpreadAttribute()) {
      const spread = resolve(field.get('argument') as NodePath, keys);
      let mayOmit = false;
      for (const value of spread) {
        if (
          value &&
          'remaining' in value &&
          (value.remaining > rest.length ||
            (value.absent && value.remaining === rest.length))
        ) {
          mayOmit = true;
          continue;
        }
        mayOmit ||= value === undefined;
        values.push(value);
      }
      if (key !== undefined && !mayOmit && spread.length) return values;
      continue;
    }
    const name = getFieldName(field);
    if (key !== undefined && name !== key && name !== null) continue;
    search.partial ||= key !== undefined && name === null;
    if (search.mode === 'presence' && !rest.length) values.push(field);
    else if (field.isObjectMethod()) {
      if (!rest.length) values.push(field);
    } else {
      const value = field.isJSXAttribute()
        ? (field.get('value') as NodePath)
        : field;
      if (search.mode && !rest.length && value.isStringLiteral())
        values.push(value);
      else if (value.isJSXExpressionContainer() || value.isObjectProperty()) {
        const written = value.isObjectProperty()
          ? value.get('value')
          : value.get('expression');
        for (const candidate of resolve(written as NodePath, rest)) {
          // Writing an absent property as a value still writes the key.
          values.push(
            candidate &&
              'remaining' in candidate &&
              candidate.remaining >= rest.length
              ? { remaining: rest.length }
              : candidate
          );
        }
      }
    }
    if (key !== undefined && name === key) return values;
  }
  if (key !== undefined) values.push({ remaining: rest.length, absent: true });
  return values;
}

export function getCallOf(ref: NodePath) {
  const site = ref.parentPath;
  return (site?.isCallExpression() || site?.isOptionalCallExpression()) &&
    site.node.callee === ref.node
    ? site
    : undefined;
}

function unknown(search: Search): [undefined] {
  search.partial = true;
  return [undefined];
}

/** The name of a field, or null for a computed key whose value is unknown. */
export function getFieldName(field: NodePath): string | null | undefined {
  if (field.isJSXAttribute() && t.isJSXIdentifier(field.node.name)) {
    return field.node.name.name;
  }
  if (field.isObjectMember())
    return getKeyName(field.get('key'), field.node.computed) ?? null;
  // <Field>{children}</Field> passes children after its attributes.
  if (field.isJSXExpressionContainer()) {
    return t.isJSXEmptyExpression(field.node.expression)
      ? undefined
      : 'children';
  }
}

/**
 * The values at `keys` of what a parameter receives in this file: the
 * arguments of the call that passed the tag into its function, or else of
 * each of its calls and JSX elements, or the items of the array whose callback
 * it is, as in `items.map((item) => ...)`, before its defaults apply.
 */
function resolveParameterValues(
  binding: Binding,
  keys: (string | undefined)[],
  search: Search,
  resolve: Resolve
): Candidate[] {
  const fn = binding.path.parentPath;
  if (!fn?.isFunction()) return [];
  const index = fn.node.params
    .filter((param) => !t.isIdentifier(param, { name: 'this' }))
    .indexOf(binding.path.node as t.Function['params'][number]);
  const patternKeys = getPatternKeys(
    binding.path,
    binding.identifier.name,
    keys[0]
  );
  if (index < 0 || !patternKeys)
    return patternKeys === null
      ? [{ remaining: keys.length - 1, absent: true }]
      : [];
  const valueKeys = [...patternKeys, ...keys];
  const call = fn.parentPath;
  const method = call.isCallExpression() ? call.get('callee') : undefined;
  if (
    index === 0 &&
    call.isCallExpression() &&
    call.node.arguments[0] === fn.node &&
    method?.isMemberExpression() &&
    arrayCallbackMethods.has(
      getKeyName(method.get('property'), method.node.computed) ?? ''
    )
  ) {
    return resolve(method.get('object'), [undefined, ...valueKeys]);
  }
  const argument = (
    site: NodePath<t.CallExpression | t.OptionalCallExpression>
  ) =>
    resolvePosition(
      site.get('arguments') as NodePath[],
      index,
      valueKeys,
      search,
      resolve
    );
  const entered = search.calls?.get(fn.node);
  if (entered?.isJSXOpeningElement()) return resolve(entered, valueKeys);
  if (entered?.isCallExpression() || entered?.isOptionalCallExpression()) {
    // A recursive call that passes on this parameter falls back to every call.
    const forwarded = (entered.get('arguments') as NodePath[]).some(
      (arg) =>
        arg.isIdentifier() &&
        arg.scope.getBinding(arg.node.name)?.path.parentPath?.node ===
          fn.node &&
        getArgumentIndex(entered, arg.node, search.budget) === index
    );
    if (!forwarded) return argument(entered);
  }
  const refs = getFunctionBinding(fn)?.referencePaths;
  if (!refs) return unknown(search);
  if (
    search.mode &&
    search.mode !== 'key' &&
    !entered &&
    !search.split &&
    refs.length > 1
  ) {
    const calls = refs
      .filter(
        (ref) =>
          !ref.parentPath?.isTSTypeQuery() &&
          !ref.parentPath?.isJSXClosingElement() &&
          !ref.isExportDeclaration() &&
          !ref.parentPath?.isExportSpecifier()
      )
      .map((ref) =>
        ref.parentPath?.isJSXOpeningElement() ? ref.parentPath : getCallOf(ref)
      );
    if (calls.length > 1 && calls.every((call) => call !== undefined))
      search.split = { fn: fn.node, calls };
  }
  return refs.flatMap((ref) => {
    const site = ref.parentPath;
    const call = getCallOf(ref);
    if (call) return argument(call);
    if (site?.isJSXClosingElement() || site?.isTSTypeQuery()) return [];
    // <Field label={(t) => ...} />
    if (!site?.isJSXOpeningElement() || index !== 0) return unknown(search);
    return resolve(site, valueKeys);
  });
}

/** Apply defaults from the outside in, at the level where the value went missing. */
function addDefaults(
  values: Candidate[],
  binding: Binding,
  keys: (string | undefined)[],
  resolve: Resolve
): Candidate[] {
  const { identifier } = binding;
  const { name } = identifier;
  const pattern =
    binding.kind === 'param' ? binding.path : binding.path.get('id');
  const defaults = pattern.isAssignmentPattern() ? [pattern] : [];
  pattern.traverse({
    AssignmentPattern(inner) {
      if (t.getBindingIdentifiers(inner.node.left)[name] === identifier) {
        defaults.push(inner);
      }
    },
  });
  return defaults.reduce((values, inner) => {
    const valueKeys = [
      ...(getPatternKeys(inner.get('left'), name) ?? []),
      ...keys,
    ];
    const supplied = values.filter(
      (value) =>
        value && ('node' in value || value.remaining < valueKeys.length)
    );
    if (supplied.length === values.length) return values;
    // An unknown caller can supply a value even when the binding has a default.
    if (values.includes(undefined)) supplied.push(undefined);
    return [...supplied, ...resolve(inner.get('right'), valueKeys)];
  }, values);
}

const argumentReads = new WeakMap<t.Function, boolean>();

/** Whether `fn` reads its own `arguments` object. */
function readsArguments(fn: NodePath<t.Function>): boolean {
  if (fn.isArrowFunctionExpression()) return false;
  const cached = argumentReads.get(fn.node);
  if (cached !== undefined) return cached;
  let reads = false;
  fn.traverse({
    Function(inner) {
      if (!inner.isArrowFunctionExpression()) inner.skip();
    },
    Identifier(id) {
      if (id.node.name === 'arguments' && id.isReferencedIdentifier()) {
        reads = true;
        id.stop();
      }
    },
  });
  argumentReads.set(fn.node, reads);
  return reads;
}

function findLocalFunction(
  scope: Scope,
  name: string,
  file: string,
  follower: HelperFollower,
  seen: Set<string>
): FoundFunction | undefined {
  return findBindingFunction(scope.getBinding(name), file, follower, seen);
}

/**
 * `file` as a cache key: platform separators (on Windows, scanned paths use /
 * and resolved ones use \), without `.` or empty segments. `..` is kept
 * because after a symlink it can lead to a different file.
 */
function toPathKey(file: string): string {
  return file
    .split(nodePath.posix.sep)
    .join(nodePath.sep)
    .split(nodePath.sep)
    .filter(
      (segment, index) => index === 0 || (segment !== '' && segment !== '.')
    )
    .join(nodePath.sep);
}

/** The resolved file and export name of an imported value binding. */
function getImportKey(
  binding: Binding | undefined,
  file: string,
  follower: HelperFollower
): string | undefined {
  const path = binding?.path;
  if (
    !path ||
    !(path.isImportSpecifier() || path.isImportDefaultSpecifier()) ||
    !path.parentPath.isImportDeclaration()
  ) {
    return;
  }
  const source = path.parentPath.node.source.value;
  if (isGTMessageImportSource(source)) return;
  let resolved: string | null;
  try {
    resolved = resolveImportPath(
      file,
      source,
      follower.parsingOptions,
      follower.resolvedImports
    );
  } catch {
    return;
  }
  if (!resolved) return;
  const name = path.isImportSpecifier()
    ? getImportedName(path.node)
    : 'default';
  return `${toPathKey(resolved)}\0${name}`;
}

/** The function a binding declares, defines as a const, or imports. */
export function findBindingFunction(
  binding: Binding | undefined,
  file: string,
  follower: HelperFollower,
  seen: Set<string>
): FoundFunction | undefined {
  const path = binding?.path;
  if (!path) return;
  if (path.isFunctionDeclaration()) {
    return { fn: path, file, reassigned: !binding.constant };
  }
  // The name of a function expression, inside its own body.
  if (path.isFunctionExpression()) return { fn: path, file };
  if (path.isVariableDeclarator()) {
    const init = path.get('init');
    if (init.isArrowFunctionExpression() || init.isFunctionExpression()) {
      return { fn: init, file, reassigned: !binding.constant };
    }
    return;
  }
  if (
    (path.isImportSpecifier() || path.isImportDefaultSpecifier()) &&
    path.parentPath.isImportDeclaration() &&
    path.parentPath.node.importKind !== 'type' &&
    !(path.isImportSpecifier() && path.node.importKind === 'type')
  ) {
    const name = path.isImportSpecifier()
      ? getImportedName(path.node)
      : 'default';
    return findExport(
      path.parentPath.node.source.value,
      name,
      file,
      follower,
      seen
    );
  }
}

/** The function `source`, imported from `fromFile`, exports as `name`. */
function findExport(
  source: string,
  name: string,
  fromFile: string,
  follower: HelperFollower,
  seen: Set<string>
): FoundFunction | undefined {
  if (isGTMessageImportSource(source)) return;
  let file: string | null;
  try {
    file = resolveImportPath(
      fromFile,
      source,
      follower.parsingOptions,
      follower.resolvedImports
    );
  } catch {
    // A malformed tsconfig.json leaves the import unresolved.
    return;
  }
  if (!file || file.split(nodePath.sep).includes('node_modules')) return;
  const key = `${file}\0${name}`;
  if (seen.has(key)) return;
  seen.add(key);
  const summary = loadExportSummary(file, follower);
  if (!summary) return;
  if (!summary.names.has(name)) {
    // export * never re-exports a default.
    if (name === 'default') return;
    for (const starSource of summary.stars) {
      const found = findExport(starSource, name, file, follower, seen);
      if (found) return found;
    }
    return;
  }
  const program = loadProgram(file, follower);
  if (!program) return;
  const starSources: string[] = [];
  for (const statement of program.get('body')) {
    if (statement.isExportDefaultDeclaration()) {
      if (name !== 'default') continue;
      const declaration = statement.get('declaration');
      // An overload signature, followed by the implementation.
      if (declaration.isTSDeclareFunction()) continue;
      if (declaration.isIdentifier()) {
        return findLocalFunction(
          program.scope,
          declaration.node.name,
          file,
          follower,
          seen
        );
      }
      if (declaration.isFunctionDeclaration()) {
        const id = declaration.node.id;
        const reassigned = !!id && !program.scope.getBinding(id.name)?.constant;
        return { fn: declaration, file, reassigned };
      }
      if (
        declaration.isArrowFunctionExpression() ||
        declaration.isFunctionExpression()
      ) {
        return { fn: declaration, file };
      }
      return;
    }
    if (statement.isExportAllDeclaration()) {
      if (statement.node.exportKind !== 'type') {
        starSources.push(statement.node.source.value);
      }
      continue;
    }
    if (
      !statement.isExportNamedDeclaration() ||
      statement.node.exportKind === 'type'
    ) {
      continue;
    }
    const { declaration, specifiers } = statement.node;
    if (
      (t.isFunctionDeclaration(declaration) && declaration.id?.name === name) ||
      (t.isVariableDeclaration(declaration) &&
        declaration.declarations.some((d) => t.isIdentifier(d.id, { name })))
    ) {
      return findLocalFunction(program.scope, name, file, follower, seen);
    }
    for (const specifier of specifiers) {
      if (
        !t.isExportSpecifier(specifier) ||
        specifier.exportKind === 'type' ||
        (t.isIdentifier(specifier.exported)
          ? specifier.exported.name
          : specifier.exported.value) !== name
      ) {
        continue;
      }
      return statement.node.source
        ? findExport(
            statement.node.source.value,
            specifier.local.name,
            file,
            follower,
            seen
          )
        : findLocalFunction(
            program.scope,
            specifier.local.name,
            file,
            follower,
            seen
          );
    }
  }
  // export * never re-exports a default.
  if (name === 'default') return;
  for (const starSource of starSources) {
    const found = findExport(starSource, name, file, follower, seen);
    if (found) return found;
  }
}

function parseFile(file: string, follower: HelperFollower): t.File | undefined {
  try {
    const { value: code, reads } = captureReads(() => readSourceFile(file));
    follower.fileReads.set(file, reads);
    return parse(code, {
      sourceType: 'module',
      plugins: getSourceParserPlugins(file),
    });
  } catch {
    // A file that cannot be read or parsed has no function to follow.
    follower.skippedFiles.push(file);
  }
}

/** The value names a file exports and the sources it re-exports with `export *`. */
function loadExportSummary(
  file: string,
  follower: HelperFollower
): ExportSummary | undefined {
  if (!follower.exportSummaries.has(file)) {
    const ast = parseFile(file, follower);
    let summary: ExportSummary | null = null;
    if (ast) {
      summary = { names: new Set(), stars: [] };
      for (const statement of ast.program.body) {
        if (t.isExportDefaultDeclaration(statement)) {
          summary.names.add('default');
        } else if (t.isExportAllDeclaration(statement)) {
          if (statement.exportKind !== 'type') {
            summary.stars.push(statement.source.value);
          }
        } else if (
          t.isExportNamedDeclaration(statement) &&
          statement.exportKind !== 'type'
        ) {
          const { declaration, specifiers } = statement;
          if (t.isFunctionDeclaration(declaration) && declaration.id) {
            summary.names.add(declaration.id.name);
          } else if (t.isVariableDeclaration(declaration)) {
            for (const declarator of declaration.declarations) {
              if (t.isIdentifier(declarator.id)) {
                summary.names.add(declarator.id.name);
              }
            }
          }
          for (const specifier of specifiers) {
            if (t.isExportSpecifier(specifier)) {
              summary.names.add(
                t.isIdentifier(specifier.exported)
                  ? specifier.exported.name
                  : specifier.exported.value
              );
            }
          }
        }
      }
    }
    follower.exportSummaries.set(file, summary);
    return summary ?? undefined;
  }
  replayReads(follower.fileReads.get(file) ?? []);
  const summary = follower.exportSummaries.get(file);
  // Every caller names the file it cannot follow into, not only the first.
  if (!summary) follower.skippedFiles.push(file);
  return summary ?? undefined;
}

/** The traversed program of a file that exports a followed function. */
function loadProgram(
  file: string,
  follower: HelperFollower
): NodePath<t.Program> | undefined {
  const { programs } = follower;
  if (programs.has(file)) {
    const cached = programs.get(file)!;
    programs.delete(file);
    programs.set(file, cached);
    replayReads(follower.fileReads.get(file) ?? []);
    if (!cached) follower.skippedFiles.push(file);
    return cached ?? undefined;
  }
  let program: NodePath<t.Program> | null = null;
  const ast = parseFile(file, follower);
  if (ast) {
    try {
      follower.normalizeImports?.(file, ast);
      traverse(ast, {
        Program(path) {
          program = path;
          path.stop();
        },
      });
    } catch {
      // Babel parses some files whose scopes it cannot build.
      program = null;
      follower.skippedFiles.push(file);
    }
  }
  programs.set(file, program);
  if (programs.size > maxCachedPrograms) {
    programs.delete(programs.keys().next().value!);
  }
  return program ?? undefined;
}

import nodePath from 'node:path';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import type { Binding, NodePath, Scope } from '@babel/traverse';
import * as t from '@babel/types';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import type { MessageTreeHashMetadata } from 'generaltranslation/id';
import type { ParsingConfigOptions } from '../../../../../types/parsing.js';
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
  /** The call that passed the tag, when it is in the function's file. */
  site: NodePath | undefined;
  budget: TagContext['budget'];
};

/**
 * State of one extraction run for following a useGT() or getGT() tag into
 * the functions it is passed to, also in other files.
 */
export type HelperFollower = {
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

type Resolve = (
  value: NodePath,
  keys: (string | undefined)[]
) => (NodePath | undefined)[];

/** A lookup of the values a callee can be, which sets `partial` when this file may not show them all. */
type Search = TagContext & { partial: boolean };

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
  if (!call.isCallExpression() && !call.isOptionalCallExpression()) {
    return false;
  }
  const { follower, budget } = context;
  const file = context.config.file;
  const optionsFile = context.optionsFile ?? file;
  const index = getArgumentIndex(call.node.arguments, arg);
  if (index === undefined) return false;
  const callee = call.get('callee') as NodePath;
  const binding = callee.isIdentifier()
    ? call.scope.getBinding(callee.node.name)
    : undefined;
  const found = findCallee(binding, file, follower);
  const search: Search = { ...context, partial: false };
  const functions: FoundFunction[] = found
    ? [found]
    : resolveLocalValues(callee, [], search).flatMap((value) =>
        value?.isFunction() ? [{ fn: value, file }] : []
      );
  if (!functions.length) return budget.left < 0;
  let followable = !search.partial;
  let key: string | undefined;
  for (const { fn, file: fnFile, reassigned } of functions) {
    const param = getParameter(fn, index);
    const bound = param === null ? [] : param && bindPattern(param, keys);
    // A function can also read the tag through `arguments`, which is not followed.
    followable &&= !!bound && !reassigned && !readsArguments(fn);
    const site = fnFile === file ? call : undefined;
    for (const [paramBinding, rest] of bound ?? []) {
      key ??= getOptionsKey();
      if (key === undefined) return true;
      const paramKey = `${toPathKey(fnFile)}\0${paramBinding.identifier.start}\0${JSON.stringify(rest)}\0${site?.node.start ?? ''}`;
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
        site,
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

/**
 * The position of `arg` among the parameters, counting the elements of array
 * literals spread before it, or undefined when another spread hides it.
 */
function getArgumentIndex(
  args: t.CallExpression['arguments'],
  arg: t.Node
): number | undefined {
  let index = 0;
  for (const current of args) {
    if (current === arg) return index;
    if (!t.isSpreadElement(current)) {
      index++;
      continue;
    }
    const spread = current.argument;
    if (
      !t.isArrayExpression(spread) ||
      spread.elements.some((element) => !element || t.isSpreadElement(element))
    ) {
      return;
    }
    index += spread.elements.length;
  }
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

/** The static name of a property key, or undefined when it is computed. */
export function getKeyName(key: t.Node, computed: boolean): string | undefined {
  if (!computed && t.isIdentifier(key)) return key.name;
  if (t.isStringLiteral(key)) return key.value;
  if (t.isNumericLiteral(key)) return String(key.value);
}

/** The property path from the root of `pattern` to the binding `name`, or null when it is a rest object that leaves out the key `read` from it. */
function getPatternKeys(
  pattern: t.Node,
  name: string,
  read?: string
): string[] | null | undefined {
  if (t.isAssignmentPattern(pattern))
    return getPatternKeys(pattern.left, name, read);
  if (t.isRestElement(pattern)) return getPatternKeys(pattern.argument, name);
  if (t.isIdentifier(pattern)) return pattern.name === name ? [] : undefined;
  if (!t.isObjectPattern(pattern)) return;
  for (const property of pattern.properties) {
    const value = t.isObjectProperty(property) ? property.value : property;
    const keys = getPatternKeys(value, name, read);
    if (keys === undefined) continue;
    if (!keys) return null;
    if (t.isRestElement(property)) {
      const named = pattern.properties.map((other) =>
        t.isObjectProperty(other) ? getKeyName(other.key, other.computed) : ''
      );
      return read !== undefined && named.includes(read) ? null : keys;
    }
    const key = getKeyName(property.key, property.computed);
    return key === undefined ? undefined : [key, ...keys];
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
    const path = getPatternKeys(pattern.node, name);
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
 * An undefined entry stands for a value that can be undefined.
 */
function resolveLocalValues(
  path: NodePath,
  keys: (string | undefined)[],
  search: Search,
  seen: ReadonlySet<t.Node> = new Set()
): (NodePath | undefined)[] {
  if (seen.has(path.node) || --search.budget.left < 0) return [];
  const [key, ...rest] = keys;
  const resolve = (value: NodePath, valueKeys = keys) =>
    resolveLocalValues(value, valueKeys, search, new Set(seen).add(path.node));
  if (
    path.isTSAsExpression() ||
    path.isTSSatisfiesExpression() ||
    path.isTSNonNullExpression() ||
    path.isTSTypeAssertion() ||
    path.isParenthesizedExpression()
  ) {
    return resolve(path.get('expression') as NodePath);
  }
  if (path.isMemberExpression() || path.isOptionalMemberExpression()) {
    const name = getKeyName(path.node.property, path.node.computed);
    return resolve(path.get('object') as NodePath, [name, ...keys]);
  }
  if (path.isIdentifier()) {
    const binding = path.scope.getBinding(path.node.name);
    if (!binding)
      return path.node.name === 'undefined' ? [undefined] : unknown(search);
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
    const keyPath = getPatternKeys(declaration.node.id, path.node.name, key);
    if (!keyPath) return keyPath === null ? [undefined] : unknown(search);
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
  if (!keys.length) return path.isFunction() ? [path] : unknown(search);
  if (path.isArrayExpression()) {
    // A spread up to the index can shift any element there, so every element is read.
    const elements = path.get('elements');
    const index = Number(key);
    const shifted =
      key === undefined ||
      elements.slice(0, index + 1).some((element) => element.isSpreadElement());
    const values = (shifted ? elements : [elements[index]]).flatMap((element) =>
      element?.isSpreadElement()
        ? resolve(element.get('argument'), [undefined, ...rest])
        : element?.node
          ? resolve(element as NodePath, rest)
          : [undefined]
    );
    return shifted && key !== undefined ? [...values, undefined] : values;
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
  // The last field named `key` replaces those before it.
  const last = fields.reduce(
    (last, field, i) =>
      key !== undefined && getFieldName(field) === key ? i : last,
    -1
  );
  const values = fields.slice(Math.max(last, 0)).flatMap((field) => {
    if (field.isSpreadElement() || field.isJSXSpreadAttribute()) {
      return resolve(field.get('argument') as NodePath);
    }
    const name = getFieldName(field);
    // A computed key can be `key`, but it does not replace the fields before it.
    search.partial ||= key !== undefined && name === null;
    if (key !== undefined && name !== key && name !== null) return [];
    if (field.isObjectMethod()) return rest.length ? [] : [field];
    if (field.isObjectProperty()) return resolve(field.get('value'), rest);
    const value = field.isJSXAttribute()
      ? (field.get('value') as NodePath)
      : field;
    return value.isJSXExpressionContainer()
      ? resolve(value.get('expression') as NodePath, rest)
      : [];
  });
  // A spread reports its own missing field.
  return last < 0 && key !== undefined && !values.length ? [undefined] : values;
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
function getFieldName(field: NodePath): string | null | undefined {
  if (field.isJSXAttribute() && t.isJSXIdentifier(field.node.name)) {
    return field.node.name.name;
  }
  if (field.isObjectMember() && field.node.computed) {
    const { confident, value } = field.get('key').evaluate();
    return confident ? String(value) : null;
  }
  if (field.isObjectMember()) return getKeyName(field.node.key, false);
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
): (NodePath | undefined)[] {
  const fn = binding.path.parentPath;
  if (!fn?.isFunction()) return [];
  const index = fn.node.params
    .filter((param) => !t.isIdentifier(param, { name: 'this' }))
    .indexOf(binding.path.node as t.Function['params'][number]);
  const patternKeys = getPatternKeys(
    binding.path.node,
    binding.identifier.name,
    keys[0]
  );
  if (index < 0 || !patternKeys) return patternKeys === null ? [undefined] : [];
  const valueKeys = [...patternKeys, ...keys];
  const call = fn.parentPath;
  const method = call.isCallExpression() ? call.get('callee') : undefined;
  if (
    index === 0 &&
    call.isCallExpression() &&
    call.node.arguments[0] === fn.node &&
    method?.isMemberExpression() &&
    arrayCallbackMethods.has(
      getKeyName(method.node.property, method.node.computed) ?? ''
    )
  ) {
    return resolve(method.get('object'), [undefined, ...valueKeys]);
  }
  /** What a call passes at `index`, from each argument that can land there, and undefined unless one surely does. */
  const argument = (
    site: NodePath<t.CallExpression | t.OptionalCallExpression>
  ) => {
    const args = site.node.arguments;
    let passed = false;
    const values = (site.get('arguments') as NodePath[]).flatMap((arg) => {
      const start = getArgumentIndex(args, arg.node);
      if (!arg.isSpreadElement()) {
        if (start !== undefined && start !== index) return [];
        passed ||= start === index;
        return resolve(arg, valueKeys);
      }
      const spread = arg.get('argument');
      const length =
        spread.isArrayExpression() &&
        !spread.node.elements.some((element) => t.isSpreadElement(element))
          ? spread.node.elements.length
          : undefined;
      if (
        start !== undefined &&
        (start > index || index >= start + (length ?? Infinity))
      ) {
        return [];
      }
      const exact = start !== undefined && length !== undefined;
      passed ||= exact;
      return resolve(spread, [
        exact ? String(index - start) : undefined,
        ...valueKeys,
      ]);
    });
    return passed ? values : [...values, undefined];
  };
  const entered = search.enteredAt;
  if (
    fn.node === search.enteredThrough &&
    (entered?.isCallExpression() || entered?.isOptionalCallExpression())
  ) {
    // A recursive call that passes on this parameter falls back to every call.
    const forwarded = (entered.get('arguments') as NodePath[]).some(
      (arg) =>
        arg.isIdentifier() &&
        getArgumentIndex(entered.node.arguments, arg.node) === index &&
        arg.scope.getBinding(arg.node.name)?.path.parentPath?.node === fn.node
    );
    if (!forwarded) return argument(entered);
  }
  const refs = getFunctionBinding(fn)?.referencePaths;
  if (!refs) return unknown(search);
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

/**
 * `values` with each default on the way from the root of `pattern` to
 * `binding` added, outermost first, while a value can be undefined. A default
 * replaces undefined only at the value itself, because above it undefined can
 * also stand for a missing field.
 */
function addDefaults(
  values: (NodePath | undefined)[],
  binding: Binding,
  keys: (string | undefined)[],
  resolve: Resolve
): (NodePath | undefined)[] {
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
    if (!values.includes(undefined)) return values;
    const valueKeys = [
      ...(getPatternKeys(inner.node.left, name) ?? []),
      ...keys,
    ];
    return [
      ...(valueKeys.length ? values : values.filter(Boolean)),
      ...resolve(inner.get('right'), valueKeys),
    ];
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
function findBindingFunction(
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

import nodePath from 'node:path';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import type { Binding, NodePath, Scope } from '@babel/traverse';
import * as t from '@babel/types';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import type { MessageTreeHashMetadata } from 'generaltranslation/id';
import { forwards } from '../../../../../extraction/manifest/reexports.js';
import { Libraries } from '../../../../../types/libraries.js';
import type { ParsingConfigOptions } from '../../../../../types/parsing.js';
import { resolveImportPath } from '../../resolveImportPath.js';
import {
  captureReads,
  readSourceFile,
  replayReads,
  type RecordedRead,
} from '../../crossFileReads.js';
import { getSourceParserPlugins } from '../../sourceParserPlugins.js';
import { resolveCallee, type CallSite } from './followTables.js';
import { getImportedName } from './imports.js';
import { isTypeWrapper } from './staticValues.js';
import type { TagOptions } from './types.js';

// Handle CommonJS/ESM interop
const traverse = traverseModule.default || traverseModule;

/** A parameter of a function that receives a useGT() or getGT() tag. */
type FollowedParameter = {
  binding: Binding;
  options: TagOptions | undefined;
  /** The file the options are written in. */
  optionsFile: string;
  /** The file the function is written in. */
  file: string;
  /** The call that passed the tag, which a lookup in the function can read its keys from. */
  site?: CallSite;
  /** Where the parameter holds the tag, when it holds the tag in a nested object. */
  tagKeys?: string[];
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
  /**
   * The parameter an imported function receives an argument in, by resolved
   * export and argument position, so that its file is not traversed again.
   */
  importedParameters: Map<string, ImportedParameter>;
  /** Parameters whose uses are extracted once their file's types load. */
  pending: FollowedParameter[];
  /** What parsing each file read, which every later scan that uses the parse reads again. */
  fileReads: Map<string, RecordedRead[]>;
  /** Receives each file a function could not be followed into, more than once when it is read again: its messages are missing from the updates. */
  skippedFiles: string[];
};

type ExportSummary = {
  names: Set<string>;
  stars: string[];
  forwards: ReturnType<typeof forwards>;
  commonJs?: Map<string, string | undefined>;
};

type ImportedParameter = {
  param: Binding;
  paramKey: string;
  file: string;
  followable: boolean;
  /** The files finding the parameter could not read, which every caller names. */
  skippedFiles: string[];
  /** What finding the parameter read, which every caller reads again. */
  reads: RecordedRead[];
  site?: CallSite;
  tagKeys?: string[];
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
    importedParameters: new Map(),
    pending: [],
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

function mayMatchField(property: t.ObjectMember, name: string): boolean {
  return (
    property.computed ||
    t.isIdentifier(property.key, { name }) ||
    t.isStringLiteral(property.key, { value: name })
  );
}

/**
 * Queues the parameter of the function that `call` passes `arg`, a tag, to.
 * Returns false when that parameter cannot be found statically.
 */
export function followTagArgument(
  call: NodePath,
  arg: t.Node,
  options: TagOptions | undefined,
  optionsFile: string,
  file: string,
  follower: HelperFollower,
  hookOwner: t.Function | undefined,
  /** Parses `options` into a key, or reports them and returns undefined. */
  getOptionsKey: () => string | undefined,
  /** The call that passed the tag into the function `call` is written in. */
  enclosingSite?: CallSite
): boolean {
  const fields: string[] = [];
  let spread = false;
  // <Field t={t} /> passes the tag as the t field of the props.
  if (call.isJSXExpressionContainer() && call.parentPath.isJSXAttribute()) {
    const attribute = call.parentPath;
    const { name } = attribute.node;
    if (
      options ||
      !t.isJSXIdentifier(name) ||
      attribute
        .getAllNextSiblings()
        .some(
          (p) => !p.isJSXAttribute() || t.isJSXIdentifier(p.node.name, name)
        )
    )
      return false;
    fields.push(name.name);
    call = attribute.parentPath;
  }
  while (call.isObjectProperty() && call.parentPath.isObjectExpression()) {
    const { key, computed, value } = call.node;
    if (
      value !== arg ||
      computed ||
      !t.isIdentifier(key) ||
      key.name === '__proto__'
    )
      return false;
    const source = t.isExpression(value) && unwrapExpression(value);
    if (
      source &&
      t.isIdentifier(source) &&
      isReassigned(helperBinding(call.scope, source.name))
    )
      return false;
    if (
      call
        .getAllNextSiblings()
        .some((p) => !p.isObjectMember() || mayMatchField(p.node, key.name))
    )
      return false;
    fields.unshift(key.name);
    spread ||= call.parentPath.node.properties.some((p) =>
      t.isSpreadElement(p)
    );
    arg = call.parentPath.node;
    call = call.parentPath.parentPath;
  }
  if (fields.length > 1 && (options || spread)) return false;
  const element = call.isJSXOpeningElement() ? call : undefined;
  if (element ? !fields.length : !isCall(call)) return false;
  const site = call as CallSite['call'];
  const field = fields.length === 1 ? fields[0] : undefined;
  const tagKeys = fields.length > 1 ? fields : undefined;
  const callee: NodePath = element
    ? element.get('name')
    : (site as NodePath<t.CallExpression>).get('callee');
  const index = element
    ? 0
    : getArgumentIndex(site as NodePath<t.CallExpression>, arg);
  if (index === undefined) return false;
  const skippedBefore = follower.skippedFiles.length;
  const queue = (found: FoundFunction, reads: RecordedRead[] = []) => {
    const param = getParameter(found.fn, index, field);
    if (param === undefined) return false;
    // A function can also read the tag through `arguments`, which is not followed.
    const followable = !found.reassigned && !readsArguments(found.fn);
    if (param === null) return followable;
    if (fields.length && (!followable || isReassigned(param))) return false;
    const key = getOptionsKey();
    if (key === undefined) return true;
    const local = found.file === file;
    const siteKey =
      local && readsKeyParameter(found.fn) ? `\0${site.node.start}` : '';
    const parameter: ImportedParameter = {
      param,
      paramKey: `${toPathKey(found.file)}\0${param.identifier.start}${siteKey}${tagKeys ? `\0${tagKeys.join('.')}` : ''}`,
      file: found.file,
      followable,
      skippedFiles: follower.skippedFiles.slice(skippedBefore),
      reads,
      site: local ? { fn: found.fn.node, call: site } : undefined,
      tagKeys,
    };
    queueParameter(parameter, key, options, optionsFile, follower);
    return parameter;
  };
  const followTable = () => {
    if (fields.length || options) return false;
    const resolved = resolveCallee(callee, file, enclosingSite, follower);
    if (!resolved) return false;
    let followable = true;
    for (const fn of resolved.fns) followable = !!queue(fn) && followable;
    return followable;
  };
  if (!callee.isIdentifier() && !callee.isJSXIdentifier()) return followTable();
  if (callee.isJSXIdentifier() && t.react.isCompatTag(callee.node.name))
    return false;
  const calleeName = callee.node.name;
  const binding = helperBinding(call.scope, calleeName);
  if (
    (fields.length && binding?.kind === 'module') ||
    ((fields.length || binding?.kind === 'param') &&
      !visibleBinding(call.scope, calleeName))
  )
    return false;
  const importKey = getImportKey(binding, file, follower);
  const imported =
    importKey && follower.importedParameters.get(`${importKey}\0${index}`);
  if (imported) {
    replayReads(imported.reads);
    const key = getOptionsKey();
    if (key === undefined) return true;
    follower.skippedFiles.push(...imported.skippedFiles);
    queueParameter(imported, key, options, optionsFile, follower);
    return imported.followable;
  }
  const { value: found, reads } = captureReads(() =>
    findBindingFunction(binding, file, follower, new Set())
  );
  if (found) {
    const parameter = queue(found, reads);
    if (typeof parameter !== 'object') return parameter;
    if (importKey) {
      follower.importedParameters.set(`${importKey}\0${index}`, parameter);
    }
    return parameter.followable;
  }
  if (
    fields.length ||
    binding?.kind !== 'param' ||
    !hookOwner ||
    binding.path.parentPath?.node !== hookOwner ||
    binding.referencePaths.some(
      (ref) => ref.node !== callee.node && !isTypeReference(ref)
    )
  )
    return followTable();
  return followInlineCallbacks(binding, file, follower, (fn) => !!queue(fn));
}

function isCall(
  path: NodePath
): path is NodePath<t.CallExpression | t.OptionalCallExpression> {
  return path.isCallExpression() || path.isOptionalCallExpression();
}

const keyParameterReads = new WeakMap<t.Node, boolean>();

/** Whether `fn` looks up a key that one of its parameters holds, which depends on the call. */
function readsKeyParameter(fn: NodePath<t.Function>): boolean {
  const cached = keyParameterReads.get(fn.node);
  if (cached !== undefined) return cached;
  let reads = false;
  fn.traverse({
    'MemberExpression|OptionalMemberExpression'(path) {
      const { property, computed } = path.node as t.MemberExpression;
      if (!computed || !t.isIdentifier(property)) return;
      const binding = path.scope.getBinding(property.name);
      if (
        binding?.kind === 'param' &&
        binding.path.parentPath?.node === fn.node
      ) {
        reads = true;
        path.stop();
      }
    },
  });
  keyParameterReads.set(fn.node, reads);
  return reads;
}

/** Only the helper that created the translator can safely supply it to all its callbacks. */
function followInlineCallbacks(
  binding: Binding,
  file: string,
  follower: HelperFollower,
  queue: (found: FoundFunction) => boolean
): boolean {
  const fn = binding.path.parentPath;
  const [param] = fn?.isFunction() ? fn.node.params : [];
  if (
    !fn?.isFunction() ||
    fn.node.params.length !== 1 ||
    (param !== binding.identifier &&
      !t.isAssignmentPattern(param, { left: binding.identifier })) ||
    readsArguments(fn) ||
    isReassigned(binding)
  )
    return false;
  const declaration = fn.parentPath;
  const id = fn.isFunctionDeclaration()
    ? fn.node.id
    : declaration.isVariableDeclarator()
      ? declaration.node.id
      : undefined;
  if (!t.isIdentifier(id)) return false;
  const helper = declaration.scope.getBinding(id.name);
  if (!helper || isReassigned(helper)) return false;
  let followed = false;
  let complete = true;
  for (const ref of helper.referencePaths) {
    if (isTypeReference(ref)) continue;
    const site = ref.parentPath;
    const callback =
      site?.isCallExpression() &&
      site.node.callee === ref.node &&
      visibleBinding(ref.scope, id.name) === helper
        ? site.get('arguments')[0]
        : undefined;
    if (
      callback?.isArrowFunctionExpression() ||
      callback?.isFunctionExpression()
    ) {
      followed = true;
      if (!queue({ fn: callback, file })) complete = false;
      continue;
    }
    // useLabel(labels[kind]) passes the callbacks of a table.
    const resolved =
      callback?.isExpression() &&
      resolveCallee(callback, file, undefined, follower);
    if (!resolved || (resolved.mayMiss && param !== binding.identifier)) {
      complete = false;
      continue;
    }
    followed = true;
    for (const found of resolved.fns) if (!queue(found)) complete = false;
  }
  return followed && complete;
}

/** Queues the uses of a parameter for a tag configured as `key`, unless they already are. */
function queueParameter(
  { param, paramKey, file, site, tagKeys }: ImportedParameter,
  key: string,
  options: TagOptions | undefined,
  optionsFile: string,
  follower: HelperFollower
): void {
  const followedOptions = follower.followed.get(paramKey) ?? new Set();
  if (followedOptions.has(key)) return;
  followedOptions.add(key);
  follower.followed.set(paramKey, followedOptions);
  follower.pending.push({
    binding: param,
    options,
    optionsFile,
    file,
    site,
    tagKeys,
  });
}

const spreadLengths = new WeakMap<Binding, number | undefined>();

function arrayLength(array: t.Expression): number | undefined {
  if (!t.isArrayExpression(array)) return;
  const { elements } = array;
  if (elements.some((element) => !element || t.isSpreadElement(element)))
    return;
  return elements.length;
}

/** The number of arguments `...argument` passes, or undefined when it is not a known array. */
function spreadLength(
  argument: t.Expression,
  scope: Scope
): number | undefined {
  argument = unwrapExpression(argument);
  if (!t.isIdentifier(argument)) return arrayLength(argument);
  const binding = visibleBinding(scope, argument.name);
  if (!binding) return;
  if (!spreadLengths.has(binding)) {
    spreadLengths.set(binding, constArrayLength(binding));
  }
  return spreadLengths.get(binding);
}

export function visibleBinding(scope: Scope, name: string) {
  const binding = scope.getBinding(name);
  if (!binding) return;
  // Babel can bind a constructor parameter property to an outer variable of the same name.
  for (let s = scope; s && s !== binding.scope; s = s.parent) {
    if (!t.isClassMethod(s.block, { kind: 'constructor' })) continue;
    for (const param of s.block.params) {
      if (!t.isTSParameterProperty(param)) continue;
      const { parameter } = param;
      const id = t.isAssignmentPattern(parameter) ? parameter.left : parameter;
      if (t.isIdentifier(id, { name })) return;
    }
  }
  return binding;
}

function constArrayLength(binding: Binding): number | undefined {
  const { path } = binding;
  if (
    binding.kind !== 'const' ||
    !binding.constant ||
    !path.isVariableDeclarator() ||
    !t.isIdentifier(path.node.id) ||
    !path.node.init
  )
    return;
  // A const array can still change length or escape through a non-spread use.
  for (const ref of binding.referencePaths) {
    let parent = ref.parentPath;
    while (parent && isTypeWrapper(parent.node)) parent = parent.parentPath;
    if (parent?.isTSParameterProperty()) continue;
    if (!parent?.isSpreadElement() && !isTypeReference(ref)) return;
  }
  return arrayLength(unwrapExpression(path.node.init));
}

/** Babel reports parameter names of type signatures as references too. */
export function isTypeReference(ref: NodePath): boolean {
  return !!ref.find(
    (path) =>
      path.isTSType() ||
      path.isTSInterfaceDeclaration() ||
      path.isTSTypeAliasDeclaration() ||
      ((path.listKey === 'params' || path.listKey === 'parameters') &&
        !path.parentPath?.isFunction())
  );
}

/** The parameter position of `arg`, or undefined when a spread hides it. */
function getArgumentIndex(
  call: NodePath<t.CallExpression | t.OptionalCallExpression>,
  arg: t.Node
): number | undefined {
  let index = 0;
  for (const current of call.node.arguments) {
    if (current === arg) return index;
    if (!t.isSpreadElement(current)) {
      index++;
      continue;
    }
    const length = spreadLength(current.argument, call.scope);
    if (length === undefined) return;
    index += length;
  }
}

/**
 * Binding of the parameter that receives the argument at `index`, null when
 * the function declares none there, or undefined when it cannot be followed.
 */
function getParameter(
  fn: NodePath<t.Function>,
  index: number,
  field: string | undefined
): Binding | null | undefined {
  const params = fn.node.params.filter(
    (param) => !t.isIdentifier(param, { name: 'this' })
  );
  for (const param of params.slice(0, index + 1)) {
    if (t.isRestElement(param)) return;
  }
  const param = params[index];
  if (!param) return null;
  let id = t.isAssignmentPattern(param) ? param.left : param;
  if (field) {
    if (!t.isObjectPattern(id)) return;
    const [property, duplicate] = id.properties.filter(
      (p) => t.isObjectProperty(p) && mayMatchField(p, field)
    );
    if (
      duplicate ||
      !t.isObjectProperty(property) ||
      property.computed ||
      !t.isIdentifier(property.key) ||
      !t.isIdentifier(property.value)
    )
      return;
    id = property.value;
  }
  if (!t.isIdentifier(id)) return;
  return fn.scope.getOwnBinding(id.name);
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

function unwrapExpression(node: t.Expression): t.Expression {
  while (isTypeWrapper(node)) node = node.expression;
  return node;
}

const reassignedBindings = new WeakMap<Binding, boolean>();

function isReassigned(binding: Binding | undefined): boolean {
  if (!binding?.constant) return true;
  const cached = reassignedBindings.get(binding);
  if (cached !== undefined) return cached;
  // Babel counts an assignment through a type assertion as a reference.
  const reassigned = binding.referencePaths.some((ref) => {
    let target = ref;
    while (target.parentPath && isTypeWrapper(target.parentPath.node)) {
      target = target.parentPath;
    }
    const parent = target.parentPath;
    if (!parent) return false;
    if (parent.isObjectProperty()) {
      return (
        parent.node.value === target.node && parent.parentPath.isObjectPattern()
      );
    }
    return (
      parent.isArrayPattern() ||
      parent.isRestElement() ||
      parent.isUpdateExpression() ||
      ((parent.isAssignmentExpression() ||
        parent.isAssignmentPattern() ||
        parent.isForXStatement()) &&
        parent.node.left === target.node)
    );
  });
  reassignedBindings.set(binding, reassigned);
  return reassigned;
}

/** Resolve local aliases before looking up the parameter of a cached import. */
function helperBinding(scope: Scope, name: string): Binding | undefined {
  let binding = scope.getBinding(name);
  const seen = new Set<Binding>();
  while (binding?.kind === 'const' && binding.path.isVariableDeclarator()) {
    const { path } = binding;
    if (!t.isIdentifier(path.node.id) || !path.node.init) return;
    const init = unwrapExpression(path.node.init);
    if (!t.isIdentifier(init)) break;
    if (seen.has(binding) || isReassigned(binding)) return;
    seen.add(binding);
    binding = path.scope.getBinding(init.name);
  }
  return binding;
}

function findLocalFunction(
  scope: Scope,
  name: string,
  file: string,
  follower: HelperFollower,
  seen: Set<string>
): FoundFunction | undefined {
  return findBindingFunction(helperBinding(scope, name), file, follower, seen);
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
  if (!binding) return;
  const { path } = binding;
  if (path.isVariableDeclarator() && t.isIdentifier(path.node.id)) {
    const init = path.get('init');
    if (init.isArrowFunctionExpression() || init.isFunctionExpression()) {
      return { fn: init, file, reassigned: isReassigned(binding) };
    }
    return;
  }
  if (path.isFunctionDeclaration()) {
    return { fn: path, file, reassigned: isReassigned(binding) };
  }
  // The name of a function expression, inside its own body.
  if (path.isFunctionExpression()) return { fn: path, file };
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

function resolveLocalImport(
  fromFile: string,
  source: string,
  follower: HelperFollower
): string | undefined {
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
  if (file && !file.split(nodePath.sep).includes('node_modules')) return file;
}

/** Follow only explicit forwards: a star export can be ambiguous. */
export function resolveVueHelper(
  file: string,
  source: string,
  name: string,
  follower: HelperFollower
): string | undefined {
  const seen = new Set<string>();
  while (source !== Libraries.GT_VUE) {
    const target = resolveLocalImport(file, source, follower);
    if (!target || !/\.[cm]?[jt]sx?$/.test(target) || seen.has(target)) return;
    seen.add(target);
    const next = loadExportSummary(target, follower)?.forwards.get(name);
    if (!next) return;
    file = target;
    source = next.source;
    name = next.name;
  }
  return name;
}

type LocalFinder<T> = (
  scope: Scope,
  name: string,
  file: string,
  follower: HelperFollower,
  seen: Set<string>
) => T | undefined;

/** The exported binding of an import, in the file that declares it. */
export function findImportedBinding(
  specifier: NodePath<t.ImportSpecifier | t.ImportDefaultSpecifier>,
  file: string,
  follower: HelperFollower
): { binding: Binding; file: string } | undefined {
  const declaration = specifier.parentPath;
  const name = specifier.isImportSpecifier()
    ? getImportedName(specifier.node)
    : 'default';
  // A default export can be an anonymous value, which has no binding.
  if (
    !declaration.isImportDeclaration() ||
    declaration.node.importKind === 'type' ||
    !specifier.isImportSpecifier() ||
    specifier.node.importKind === 'type' ||
    name === 'default'
  )
    return;
  return findExport(
    declaration.node.source.value,
    name,
    file,
    follower,
    new Set(),
    (scope, name, file) => {
      const binding = scope.getBinding(name);
      return binding && { binding, file };
    }
  );
}

/** The function `source`, imported from `fromFile`, exports as `name`. */
function findExport<T = FoundFunction>(
  source: string,
  name: string,
  fromFile: string,
  follower: HelperFollower,
  seen: Set<string>,
  findLocal: LocalFinder<T> = findLocalFunction as LocalFinder<T>
): T | undefined {
  const file = resolveLocalImport(fromFile, source, follower);
  if (!file) return;
  const key = `${file}\0${name}`;
  if (seen.has(key)) return;
  seen.add(key);
  const summary = loadExportSummary(file, follower);
  if (!summary) return;
  const local = summary.commonJs?.get(name);
  if (!local && !summary.names.has(name)) {
    // export * never re-exports a default.
    if (name === 'default') return;
    for (const starSource of summary.stars) {
      const found = findExport(
        starSource,
        name,
        file,
        follower,
        seen,
        findLocal
      );
      if (found) return found;
    }
    return;
  }
  const program = loadProgram(file, follower);
  if (!program) return;
  if (local) return findLocal(program.scope, local, file, follower, seen);
  const starSources: string[] = [];
  for (const statement of program.get('body')) {
    if (statement.isExportDefaultDeclaration()) {
      if (name !== 'default') continue;
      const declaration = statement.get('declaration');
      // An overload signature, followed by the implementation.
      if (declaration.isTSDeclareFunction()) continue;
      if (declaration.isIdentifier()) {
        return findLocal(
          program.scope,
          declaration.node.name,
          file,
          follower,
          seen
        );
      }
      if (declaration.isFunctionDeclaration()) {
        const id = declaration.node.id;
        const reassigned =
          !!id && isReassigned(program.scope.getBinding(id.name));
        return { fn: declaration, file, reassigned } as T;
      }
      if (
        declaration.isArrowFunctionExpression() ||
        declaration.isFunctionExpression()
      ) {
        return { fn: declaration, file } as T;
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
      return findLocal(program.scope, name, file, follower, seen);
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
            seen,
            findLocal
          )
        : findLocal(program.scope, specifier.local.name, file, follower, seen);
    }
  }
  // export * never re-exports a default.
  if (name === 'default') return;
  for (const starSource of starSources) {
    const found = findExport(starSource, name, file, follower, seen, findLocal);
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

function commonJsWrite(statement: t.Statement) {
  if (!t.isExpressionStatement(statement)) return;
  let value = statement.expression;
  const targets = [];
  while (t.isAssignmentExpression(value, { operator: '=' })) {
    const { left, right } = value;
    if (
      !t.isMemberExpression(left, { computed: false }) ||
      !t.isIdentifier(left.property)
    )
      break;
    const target = left.object;
    if (
      !t.isIdentifier(target, { name: 'exports' }) &&
      !(
        t.isMemberExpression(target, { computed: false }) &&
        t.isIdentifier(target.object, { name: 'module' }) &&
        t.isIdentifier(target.property, { name: 'exports' })
      )
    )
      break;
    targets.push({ left, name: left.property.name });
    value = right;
  }
  if (targets.length) return { targets, value };
}

function isModuleMarker(node: t.CallExpression): boolean {
  const { callee, arguments: args } = node;
  const [target, key, descriptor] = args;
  if (
    !t.isMemberExpression(callee, { computed: false }) ||
    !t.isIdentifier(callee.object, { name: 'Object' }) ||
    !t.isIdentifier(callee.property, { name: 'defineProperty' }) ||
    args.length !== 3 ||
    !t.isIdentifier(target, { name: 'exports' }) ||
    !t.isStringLiteral(key, { value: '__esModule' }) ||
    !t.isObjectExpression(descriptor) ||
    descriptor.properties.length !== 1
  )
    return false;
  const [prop] = descriptor.properties;
  return (
    t.isObjectProperty(prop, { computed: false }) &&
    t.isIdentifier(prop.key, { name: 'value' }) &&
    t.isBooleanLiteral(prop.value, { value: true })
  );
}

/** Top-level named CommonJS exports whose assignments identify a local binding. */
function commonJsExports(
  program: NodePath<t.Program>
): Map<string, string | undefined> | undefined {
  if (
    program.scope.hasOwnBinding('module') ||
    program.scope.hasOwnBinding('exports')
  )
    return;
  const names = new Map<string, string | undefined>();
  const writes = new Set<t.Node>();
  for (const statement of program.node.body) {
    if (t.isTSExportAssignment(statement)) return;
    const write = commonJsWrite(statement);
    if (!write) continue;
    const local = t.isIdentifier(write.value) ? write.value.name : undefined;
    // TypeScript predeclares named exports with void 0 before assigning the helper.
    const placeholder =
      t.isUnaryExpression(write.value, { operator: 'void' }) &&
      t.isNumericLiteral(write.value.argument, { value: 0 });
    for (const { left, name } of write.targets) {
      if (name === '__proto__') return;
      if (name !== 'default' && (!placeholder || names.has(name)))
        names.set(name, names.has(name) ? undefined : local);
      writes.add(left);
    }
  }

  // Only arrows inherit this and arguments from the CommonJS wrapper.
  function checkWrapper(path: NodePath) {
    for (let child = path; child.parentPath; child = child.parentPath) {
      const parent = child.parentPath;
      if (
        parent.isFunction() &&
        !parent.isArrowFunctionExpression() &&
        (child.key === 'body' || child.listKey === 'params')
      )
        return;
      if (
        path.isThisExpression() &&
        (parent.isStaticBlock() ||
          (child.key === 'value' &&
            (parent.isClassProperty() || parent.isClassPrivateProperty())))
      )
        return;
    }
    names.clear();
    path.stop();
  }

  program.traverse({
    MemberExpression(path) {
      if (writes.has(path.node)) path.skip();
    },
    CallExpression(path) {
      // Object.defineProperty returns the exports object, so its result must be discarded.
      if (
        path.parentPath.isExpressionStatement() &&
        isModuleMarker(path.node) &&
        !path.scope.getBinding('Object')
      )
        path.skip();
    },
    ThisExpression: checkWrapper,
    Identifier(path) {
      const { name } = path.node;
      if (name !== 'module' && name !== 'exports' && name !== 'arguments')
        return;
      if (
        (!path.isReferenced() && !path.isBindingIdentifier()) ||
        path.scope.getBinding(name)
      )
        return;
      if (name === 'arguments') return checkWrapper(path);
      names.clear();
      path.stop();
    },
  });
  return names;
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
      summary = { names: new Set(), stars: [], forwards: forwards(ast) };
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
      if (
        !summary.names.size &&
        !summary.stars.length &&
        ast.program.body.some(commonJsWrite)
      ) {
        const program = loadProgram(file, follower, ast);
        if (program) summary.commonJs = commonJsExports(program);
        else summary = null;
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
  follower: HelperFollower,
  parsed?: t.File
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
  const ast = parsed ?? parseFile(file, follower);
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

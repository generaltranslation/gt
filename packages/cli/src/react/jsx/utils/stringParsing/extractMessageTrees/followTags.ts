import type { Binding, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import {
  warnStringMessageCallSync,
  warnUntrackedMessageTagSync,
} from '../../../../../console/index.js';
import type { ParsingConfig, ParsingOutput } from '../types.js';
import { loadTypeScript } from '../../typeChecker.js';
import { NonStaticMessageError, formatLocation } from './diagnostics.js';
import {
  bindPattern,
  followTagArgument,
  getCallOf,
  getConfiguredTagKey,
  getFieldName,
  getFunctionBinding,
  getKeyName,
  lookupKeys,
  survivingTagContexts,
  unconfiguredTagKey,
  type HelperCall,
  type HelperFollower,
} from './followHelpers.js';
import { parseHashMetadata } from './parseHashMetadata.js';
import { processMessage, reportSkippedMessage } from './processMessage.js';
import { processMsgCall } from './processMsgCall.js';
import { getImportedName } from './imports.js';
import type { TagOptions } from './types.js';

/**
 * Where a tag's messages are written to. `follower` is set for a tag that
 * useGT() or getGT() returns, which is followed through the objects, returns
 * and functions it is passed in; `isMsg` also extracts literal calls, as in
 * `msg('Save')`.
 */
export type TagContext = {
  config: ParsingConfig;
  output: ParsingOutput;
  isMsg: boolean;
  follower?: HelperFollower;
  /** The file a configured tag's options are written in, when not `config.file`. */
  optionsFile?: string;
  /** The `t({ ... })` call that configured the tag, where its options are reported. */
  configuredAt?: t.Node;
  /** Bindings and returning functions being processed, which `var` redeclarations and recursion can make cyclic. */
  aliasPath?: ReadonlySet<Binding | t.Node>;
  /** The function the tag entered through a parameter, whose returns go back only to the calls that passed it. */
  enteredThrough?: t.Function;
  /** Forwarded callbacks must stay paired with the tag passed at the same outer call. */
  calls?: ReadonlyMap<t.Function, HelperCall>;
  /** The selected row of each indexed expression, or null for a missing row. */
  rows?: ReadonlyMap<t.Node, string | null>;
  /** Steps left for following one useGT() or getGT() tag, shared by everything it reaches, so a recursive helper stops. */
  budget: { left: number };
};

/** Bounds the property path a tag is followed at, which a recursive helper can grow. */
const maxKeys = 8;
export const maxFollowSteps = 100_000;

/** Follows the tag a useGT() or getGT() call creates, as in `const t = useGT()`. */
export function processHookReference(
  hookRef: NodePath,
  config: ParsingConfig,
  output: ParsingOutput,
  follower: HelperFollower
): void {
  const call = hookRef.parentPath;
  if (call?.isTSTypeQuery()) return;
  // An alias, re-export or argument hides the t it creates.
  if (!call?.isCallExpression() || call.node.callee !== hookRef.node) {
    warnUntrackedTag(hookRef.node, config, output);
    return;
  }
  const context = {
    config,
    output,
    isMsg: false,
    follower,
    budget: { left: maxFollowSteps },
  };
  if (!followTag(call, [], undefined, context)) {
    warnUntrackedTag(call.node, config, output);
  }
}

/**
 * Extracts the uses of each parameter a tag was passed to, in the order they
 * were found, loading the types of each parameter's file first.
 */
export async function processFollowedParameters(
  config: ParsingConfig,
  output: ParsingOutput,
  follower: HelperFollower
): Promise<void> {
  for (
    let next = follower.pending.shift();
    next;
    next = follower.pending.shift()
  ) {
    await loadTypeScript(next.file);
    processTagBinding(next.binding, next.keys, next.options, {
      config: { ...config, file: next.file },
      output,
      isMsg: false,
      follower,
      optionsFile: next.optionsFile,
      enteredThrough: next.fn,
      calls: next.calls,
      rows: next.rows,
      budget: next.budget,
    });
  }
}

/**
 * Processes every use of a t/msg binding, or of a binding that holds the tag
 * at the property path `keys`. `options` is set when the tag is configured,
 * as in `const save = t({ context })`.
 */
export function processTagBinding(
  binding: Binding,
  keys: string[],
  options: TagOptions | undefined,
  context: TagContext
): void {
  const { config, output } = context;
  if (context.aliasPath?.has(binding)) return;
  const aliasPath = new Set(context.aliasPath).add(binding);
  for (const violation of binding.constantViolations) {
    warnUntrackedTag(violation.node, config, output);
  }
  // Exported declarations count as references, so they warn below.
  for (const ref of binding.referencePaths) {
    if (!followTag(ref, keys, options, { ...context, aliasPath })) {
      warnUntrackedTag(ref.node, config, output);
    }
  }
}

/**
 * Extracts the messages of the tag that `ref` holds at `keys`. Returns false
 * when this use cannot be followed.
 */
function followTag(
  ref: NodePath,
  keys: string[],
  configuredOptions: TagOptions | undefined,
  context: TagContext
): boolean {
  const { config, output, isMsg, follower } = context;
  const optionsFile = context.optionsFile ?? config.file;
  const parent = ref.parentPath;
  const optionsKey = () =>
    getOptionsKey(
      configuredOptions,
      context.configuredAt ?? ref.node,
      optionsFile,
      context
    );
  const extract = (
    tagged: NodePath<t.TaggedTemplateExpression>,
    options: TagOptions | undefined,
    file: string
  ) => {
    const tagKey = optionsKey();
    // Invalid options were reported where the tag was configured.
    if (tagKey === undefined) return;
    const key = `${config.file}\0${tagged.node.start}\0${tagKey}`;
    if (follower?.extracted.has(key)) return;
    follower?.extracted.add(key);
    const start = output.updates.length;
    processMessage(tagged, options, file, config, output);
    output.onMessage?.(
      config.file,
      tagged.node,
      output.updates.slice(start),
      isMsg
    );
  };
  // `typeof t` in a type has no runtime use.
  if (
    !parent ||
    parent.isTSTypeQuery() ||
    keys.length > maxKeys ||
    --context.budget.left < 0
  ) {
    return true;
  }
  if (!keys.length) {
    if (parent.isTaggedTemplateExpression() && parent.node.tag === ref.node) {
      // t`...`
      extract(parent, configuredOptions, optionsFile);
      return true;
    }
    // t('Hello')
    if (!isMsg && warnStringCall(parent, ref.node, config, output)) {
      return true;
    }
    if (
      !configuredOptions &&
      parent.isCallExpression() &&
      parent.node.callee === ref.node
    ) {
      const outer = parent.parentPath;
      if (
        outer?.isTaggedTemplateExpression() &&
        outer.node.tag === parent.node
      ) {
        // t({ ...options })`...`
        extract(outer, parent.node.arguments, config.file);
        return true;
      }
      // msg('Save')
      const start = output.updates.length;
      if (isMsg && processMsgCall(parent, config, output)) {
        output.onMessage?.(
          config.file,
          parent.node,
          output.updates.slice(start),
          isMsg
        );
        return true;
      }
      // A configured tag is never configured again, so its aliases start a new path.
      return followTag(parent, [], parent.node.arguments, {
        ...context,
        optionsFile: config.file,
        configuredAt: parent.node,
        aliasPath: undefined,
      });
    }
  }
  // await getGT(), t as GT, t!
  const value = unwrapTypeExpressions(ref, true);
  const holder = value.parentPath;
  if (!holder) return false;
  if (
    follower &&
    holder.isAssignmentPattern() &&
    holder.node.right === value.node
  ) {
    const property = holder.parentPath;
    const pattern = property.parentPath;
    const declaration = pattern?.parentPath;
    if (
      !property.isObjectProperty() ||
      !pattern?.isObjectPattern() ||
      !declaration?.isVariableDeclarator() ||
      !declaration.node.init
    )
      return false;
    const key = getFieldName(property);
    const bound = bindPattern(holder.get('left'), keys);
    if (key == null || !bound) return false;
    const { contexts, partial } = survivingTagContexts(
      declaration,
      key,
      context
    );
    if (partial) warnUntrackedTag(holder.node, config, output);
    for (const current of contexts) {
      for (const [binding, rest] of bound) {
        processTagBinding(binding, rest, configuredOptions, current);
      }
    }
    return true;
  }
  if (holder.isVariableDeclarator() && holder.node.init === value.node) {
    // const translate = t, const { t } = useForm()
    const bound = bindPattern(holder.get('id'), keys);
    for (const [binding, rest] of bound ?? []) {
      processTagBinding(binding, rest, configuredOptions, context);
    }
    return !!bound;
  }
  if (
    follower &&
    keys.length &&
    (holder.isMemberExpression() || holder.isOptionalMemberExpression()) &&
    holder.node.object === value.node
  ) {
    const [key, ...rest] = keys;
    const name = getKeyName(
      holder.get('property') as NodePath,
      holder.node.computed
    );
    if (name !== undefined) {
      return (
        name !== key || followTag(holder, rest, configuredOptions, context)
      );
    }
    if (key === undefined) return false;
    const choices = lookupKeys(holder.get('property') as NodePath, context);
    if (choices && !choices.has(key)) return true;
    if (choices?.size !== 1) warnUntrackedTag(holder.node, config, output);
    const rows = new Map(context.rows).set(holder.node, key);
    return followTag(holder, rest, configuredOptions, { ...context, rows });
  }
  const field = holder.isJSXExpressionContainer() ? holder.parentPath : holder;
  if (
    follower &&
    field &&
    ((field.parentPath?.isObjectExpression() &&
      ((field.isObjectProperty() && field.node.value === value.node) ||
        field.isSpreadElement())) ||
      (field.parentPath?.isJSXOpeningElement() &&
        (field.isJSXAttribute() || field.isJSXSpreadAttribute())))
  ) {
    const spread = field.isSpreadElement() || field.isJSXSpreadAttribute();
    const key = spread ? keys[0] : getFieldName(field);
    if (key == null) return false;
    const { contexts, partial } = survivingTagContexts(field, key, context);
    if (partial) warnUntrackedTag(field.node, config, output);
    const path = spread ? keys : [key, ...keys];
    const target = field.parentPath.isJSXOpeningElement()
      ? field
      : field.parentPath;
    let followed = true;
    for (const current of contexts) {
      if (!followTag(target, path, configuredOptions, current)) {
        followed = false;
      }
    }
    return followed;
  }
  const returnedFrom = holder.isReturnStatement()
    ? holder.getFunctionParent()
    : holder.isArrowFunctionExpression() && holder.node.body === value.node
      ? holder
      : undefined;
  if (follower && returnedFrom) {
    // return t, () => ({ t })
    return followReturn(returnedFrom, keys, configuredOptions, context);
  }
  // helper(t), labels[kind](t), helper({ t }), helper(t({ ...options }))
  if (
    follower &&
    followTagArgument(
      holder,
      value.node,
      keys,
      configuredOptions,
      { ...context, follower },
      optionsKey
    )
  ) {
    return true;
  }
  // useCallback(..., [t]) only lists the tag as a dependency.
  return isHookDependency(ref);
}

/**
 * Follows a tag that `fn` returns at `keys` to the calls of `fn` in this file.
 * Returns false when `fn` is used other than by calling it.
 */
function followReturn(
  fn: NodePath,
  keys: string[],
  options: TagOptions | undefined,
  context: TagContext
): boolean {
  if (!fn.isFunction()) return false;
  if (context.aliasPath?.has(fn.node)) return true;
  const aliasPath = new Set(context.aliasPath).add(fn.node);
  const entered = context.calls?.get(fn.node);
  if (entered && !entered.isJSXOpeningElement())
    return followTag(entered, keys, options, { ...context, aliasPath });
  if (fn.node === context.enteredThrough) return false;
  const refs = getFunctionBinding(fn)?.referencePaths;
  if (!refs) return false;
  let followed = true;
  for (const ref of refs) {
    if (ref.parentPath?.isTSTypeQuery()) continue;
    const call = getCallOf(ref);
    if (!call) followed = false;
    else if (!followTag(call, keys, options, { ...context, aliasPath })) {
      warnUntrackedTag(call.node, context.config, context.output);
    }
  }
  return followed;
}

/** The argument position of each React hook's dependency array. */
const reactHookDependencyPositions = new Map<string, number>([
  ['useCallback', 1],
  ['useMemo', 1],
  ['useEffect', 1],
  ['useLayoutEffect', 1],
  ['useInsertionEffect', 1],
  ['useImperativeHandle', 2],
]);

/** The name `react` exports `callee` as: `useMemo`, `R.useMemo` or a renamed import. */
function getReactImportName(callee: NodePath): string | undefined {
  const importOf = (id: NodePath) =>
    id.isIdentifier() ? id.scope.getBinding(id.node.name)?.path : undefined;
  const fromReact = (specifier: NodePath | undefined) =>
    specifier?.parentPath?.isImportDeclaration() &&
    specifier.parentPath.node.source.value === 'react';
  if (callee.isIdentifier()) {
    const specifier = importOf(callee);
    return specifier?.isImportSpecifier() && fromReact(specifier)
      ? getImportedName(specifier.node)
      : undefined;
  }
  if (callee.isMemberExpression() && !callee.node.computed) {
    const specifier = importOf(callee.get('object'));
    const property = callee.node.property;
    return (specifier?.isImportNamespaceSpecifier() ||
      specifier?.isImportDefaultSpecifier() ||
      (specifier?.isImportSpecifier() &&
        getImportedName(specifier.node) === 'default')) &&
      fromReact(specifier) &&
      t.isIdentifier(property)
      ? property.name
      : undefined;
  }
}

/** Whether `path` is listed in a React hook's dependency array. */
function isHookDependency(path: NodePath): boolean {
  const array = path.parentPath;
  const call = array?.parentPath;
  if (!array?.isArrayExpression() || !call?.isCallExpression()) return false;
  const name = getReactImportName(call.get('callee'));
  const position =
    name === undefined ? undefined : reactHookDependencyPositions.get(name);
  return position !== undefined && call.node.arguments[position] === array.node;
}

/**
 * Key of the tag `options` configure, or of an unconfigured tag. Invalid
 * options are reported in `file` and give undefined.
 */
function getOptionsKey(
  options: TagOptions | undefined,
  fallback: t.Node,
  file: string,
  { config, output }: TagContext
): string | undefined {
  if (!options) return unconfiguredTagKey;
  try {
    return getConfiguredTagKey(parseHashMetadata(options, fallback));
  } catch (error) {
    if (!(error instanceof NonStaticMessageError)) throw error;
    reportSkippedMessage(error, file, config, output);
    // Follow invalid options in manifest scans so the helper cannot appear exact from other callers.
    if (output.onMessage) return 'unresolved';
  }
}

/** Warns when `path` calls `callee`, a translation function, with a string. */
function warnStringCall(
  path: NodePath,
  callee: t.Node,
  config: ParsingConfig,
  output: ParsingOutput
): boolean {
  if (!path.isCallExpression() || path.node.callee !== callee) return false;
  const [message] = path.node.arguments;
  if (!t.isStringLiteral(message) && !t.isTemplateLiteral(message)) {
    return false;
  }
  output.warnings.add(
    warnStringMessageCallSync(config.file, formatLocation(path.node))
  );
  return true;
}

function warnUntrackedTag(
  node: t.Node,
  config: ParsingConfig,
  output: ParsingOutput
): void {
  output.warnings.add(
    warnUntrackedMessageTagSync(config.file, formatLocation(node))
  );
}

/**
 * The outermost of `node as T`, `node!`, `node satisfies T` and `<T>node`
 * around `path`, and of `await node` too when `awaits` is set.
 */
function unwrapTypeExpressions(path: NodePath, awaits = false): NodePath {
  let current = path;
  for (;;) {
    const parent = current.parentPath;
    const wraps =
      ((parent?.isTSAsExpression() ||
        parent?.isTSNonNullExpression() ||
        parent?.isTSSatisfiesExpression() ||
        parent?.isTSTypeAssertion()) &&
        parent.node.expression === current.node) ||
      (awaits &&
        parent?.isAwaitExpression() &&
        parent.node.argument === current.node);
    if (!wraps || !parent) return current;
    current = parent;
  }
}

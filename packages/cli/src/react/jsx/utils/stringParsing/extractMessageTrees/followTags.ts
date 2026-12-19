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
  followTagArgument,
  getConfiguredTagKey,
  getReturnedField,
  isReassigned,
  isTypeReference,
  unconfiguredTagKey,
  type HelperFollower,
  type ReturnedField,
} from './followHelpers.js';
import { parseHashMetadata } from './parseHashMetadata.js';
import { processMessage, reportSkippedMessage } from './processMessage.js';
import { processMsgCall } from './processMsgCall.js';
import { getImportedName } from './imports.js';
import type { TagOptions } from './types.js';

/**
 * Where a tag's messages are written to. `follower` is set for a tag that
 * useGT() or getGT() returns, which is followed into the functions it is
 * passed to; `isMsg` also extracts literal calls, as in `msg('Save')`.
 */
export type TagContext = {
  config: ParsingConfig;
  output: ParsingOutput;
  isMsg: boolean;
  follower?: HelperFollower;
  /** Passing the tag through a parameter loses the association with the originating call. */
  hookOwner?: t.Function;
  /** The file a configured tag's options are written in, when not `config.file`. */
  optionsFile?: string;
  /** The `t({ ... })` call that configured the tag, where its options are reported. */
  configuredAt?: t.Node;
  /** Bindings being processed, which `var` redeclarations can make cyclic. */
  aliasPath?: ReadonlySet<Binding>;
  /** The function whose parameter received the tag, whose calls get it back only from the call that passed it. */
  enteredThrough?: t.Node;
};

/** Follows `const t = useGT()` / `const t = await getGT()` to the t binding. */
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
  // await getGT(), useGT() as GT, (await getGT())!
  const created = unwrapTypeExpressions(call, true);
  const declarator = created.parentPath;
  const hookOwner = call.getFunctionParent()?.node;
  const context: TagContext = {
    config,
    output,
    isMsg: false,
    follower,
    hookOwner,
  };
  // helper(useGT())
  if (
    declarator &&
    followTagArgument(
      declarator,
      created.node,
      undefined,
      config.file,
      config.file,
      follower,
      hookOwner,
      () => unconfiguredTagKey,
      (helperCall, returned) =>
        followCallResult(helperCall, returned, undefined, context)
    )
  ) {
    return;
  }
  // return { t: useGT() }
  if (followReturnedTag(created, undefined, context)) return;
  // useGT()('Hello')
  if (declarator && warnStringCall(declarator, created.node, config, output)) {
    return;
  }
  const binding =
    declarator?.isVariableDeclarator() && t.isIdentifier(declarator.node.id)
      ? declarator.scope.getBinding(declarator.node.id.name)
      : undefined;
  if (!binding) {
    warnUntrackedTag(call.node, config, output);
    return;
  }
  processTagBinding(binding, undefined, context);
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
    processTagBinding(next.binding, next.options, {
      config: { ...config, file: next.file },
      output,
      isMsg: false,
      follower,
      optionsFile: next.optionsFile,
      enteredThrough: next.binding.path.parentPath?.node,
    });
  }
}

/**
 * Processes every use of a t/msg binding. `options` is set when the binding
 * is a configured tag, as in `const save = t({ context })`.
 */
export function processTagBinding(
  binding: Binding,
  options: TagOptions | undefined,
  context: TagContext
): void {
  const { config, output } = context;
  if (context.aliasPath?.has(binding)) return;
  const aliasPath = new Set(context.aliasPath).add(binding);
  const hookOwner =
    binding.kind === 'const' && binding.constant
      ? context.hookOwner
      : undefined;
  for (const violation of binding.constantViolations) {
    warnUntrackedTag(violation.node, config, output);
  }
  // Exported declarations count as references, so they warn below.
  for (const ref of binding.referencePaths) {
    processTagReference(ref, options, { ...context, aliasPath, hookOwner });
  }
}

function processTagReference(
  ref: NodePath,
  configuredOptions: TagOptions | undefined,
  context: TagContext
): void {
  const { config, output, isMsg, follower } = context;
  const optionsFile = context.optionsFile ?? config.file;
  const parent = ref.parentPath;
  // `typeof t` in a type has no runtime use.
  if (parent?.isTSTypeQuery()) return;
  if (parent?.isTaggedTemplateExpression() && parent.node.tag === ref.node) {
    // t`...`
    const start = output.updates.length;
    processMessage(parent, configuredOptions, optionsFile, config, output);
    output.onMessage?.(
      config.file,
      parent.node,
      output.updates.slice(start),
      isMsg
    );
    return;
  }
  // t('Hello')
  if (!isMsg && parent && warnStringCall(parent, ref.node, config, output)) {
    return;
  }
  if (
    !configuredOptions &&
    parent?.isCallExpression() &&
    parent.node.callee === ref.node
  ) {
    const outer = parent.parentPath;
    const start = output.updates.length;
    if (outer?.isTaggedTemplateExpression() && outer.node.tag === parent.node) {
      // t({ ...options })`...`
      processMessage(outer, parent.node.arguments, config.file, config, output);
      output.onMessage?.(
        config.file,
        outer.node,
        output.updates.slice(start),
        isMsg
      );
      return;
    }
    // msg('Save')
    if (isMsg && processMsgCall(parent, config, output)) {
      output.onMessage?.(
        config.file,
        parent.node,
        output.updates.slice(start),
        isMsg
      );
      return;
    }
    // const save = t({ ...options }), const save = t({ ...options })!
    const configured = unwrapTypeExpressions(parent);
    const alias = getAliasBinding(configured.parentPath, configured.node);
    if (alias) {
      // A configured tag is never configured again, so its aliases start a new path.
      processTagBinding(alias, parent.node.arguments, {
        ...context,
        optionsFile: config.file,
        configuredAt: parent.node,
        aliasPath: undefined,
      });
      return;
    }
    const configuredContext: TagContext = {
      ...context,
      optionsFile: config.file,
      configuredAt: parent.node,
      aliasPath: undefined,
    };
    // helper(t({ ...options })), helper(t({ ...options })!)
    if (
      follower &&
      configured.parentPath &&
      followTagArgument(
        configured.parentPath,
        configured.node,
        parent.node.arguments,
        config.file,
        config.file,
        follower,
        context.hookOwner,
        () =>
          getOptionsKey(
            parent.node.arguments,
            parent.node,
            config.file,
            context
          ),
        (helperCall, returned) =>
          followCallResult(
            helperCall,
            returned,
            parent.node.arguments,
            configuredContext
          )
      )
    ) {
      return;
    }
    // return { t: t({ ...options }) }
    if (
      follower &&
      followReturnedTag(configured, parent.node.arguments, configuredContext)
    ) {
      return;
    }
  }
  const argument = unwrapTypeExpressions(ref);
  // const translate = t, const translate = t as GT
  const alias = getAliasBinding(argument.parentPath, argument.node);
  if (alias) {
    processTagBinding(alias, configuredOptions, context);
    return;
  }
  // helper(t), helper(t as GT)
  if (
    follower &&
    argument.parentPath &&
    followTagArgument(
      argument.parentPath,
      argument.node,
      configuredOptions,
      optionsFile,
      config.file,
      follower,
      context.hookOwner,
      () =>
        getOptionsKey(
          configuredOptions,
          context.configuredAt ?? ref.node,
          optionsFile,
          context
        ),
      (helperCall, returned) =>
        followCallResult(helperCall, returned, configuredOptions, context)
    )
  ) {
    return;
  }
  // return { t }
  if (follower && followReturnedTag(argument, configuredOptions, context)) {
    return;
  }
  // useCallback(..., [t]) only lists the tag as a dependency.
  if (isHookDependency(ref)) return;
  warnUntrackedTag(ref.node, config, output);
}

/**
 * Follows a tag that a same-file helper returns as a field to each call of
 * the helper. A returned parameter is followed from the call that passed it.
 */
function followReturnedTag(
  value: NodePath,
  options: TagOptions | undefined,
  context: TagContext
): boolean {
  const returned = getReturnedField(value);
  if (!returned) return false;
  if (context.enteredThrough === returned.fn.node) {
    const binding =
      value.isIdentifier() && value.scope.getBinding(value.node.name);
    return (
      !!binding &&
      binding.kind === 'param' &&
      binding.path.parentPath?.node === returned.fn.node &&
      !isReassigned(binding)
    );
  }
  for (const call of returned.calls) {
    followCallResult(call, returned, options, context);
  }
  return true;
}

/**
 * Follows the tag the object `call` returns holds at `returned.field`. A
 * result it cannot follow is reported where the helper returns the tag.
 */
function followCallResult(
  call: NodePath<t.CallExpression>,
  { value, fn, field }: ReturnedField,
  options: TagOptions | undefined,
  context: TagContext
): void {
  const { config, output } = context;
  const resultContext = { ...context, hookOwner: undefined };
  const typed = unwrapTypeExpressions(call);
  if (fn.node.async && !typed.parentPath?.isAwaitExpression()) {
    warnUntrackedTag(value, config, output);
    return;
  }
  const result = unwrapTypeExpressions(typed, true);
  const holder = result.parentPath;
  if (!holder || holder.isExpressionStatement()) return;
  const read = getFieldRead(holder, result.node);
  if (read !== undefined) {
    if (read === field) processTagReference(holder, options, resultContext);
    else if (read === null) warnUntrackedTag(value, config, output);
    return;
  }
  if (holder.isVariableDeclarator() && holder.node.init === result.node) {
    const id = holder.get('id');
    // const { t } = useForm()
    if (id.isObjectPattern()) {
      const bindings = getDestructuredFields(id, field);
      if (!bindings) {
        warnUntrackedTag(value, config, output);
        return;
      }
      for (const binding of bindings) {
        processTagBinding(binding, options, resultContext);
      }
      return;
    }
    // const form = useForm(); form.t`...`
    const binding = id.isIdentifier()
      ? holder.scope.getBinding(id.node.name)
      : undefined;
    if (binding && !isReassigned(binding)) {
      const reads: NodePath[] = [];
      for (const ref of binding.referencePaths) {
        if (isTypeReference(ref)) continue;
        const parent = ref.parentPath;
        const name = parent && getFieldRead(parent, ref.node);
        if (!parent || !name) {
          warnUntrackedTag(value, config, output);
          return;
        }
        if (name === field) reads.push(parent);
      }
      for (const read of reads) {
        processTagReference(read, options, resultContext);
      }
      return;
    }
  }
  warnUntrackedTag(value, config, output);
}

/**
 * The field `path` reads from `object`, null when it reads a computed field
 * or writes one, or undefined when `path` does not read from `object`.
 */
function getFieldRead(
  path: NodePath,
  object: t.Node
): string | null | undefined {
  if (!path.isMemberExpression() || path.node.object !== object) return;
  const { property, computed } = path.node;
  if (computed || !t.isIdentifier(property)) return null;
  const parent = path.parentPath;
  const written =
    (parent.isAssignmentExpression() && parent.node.left === path.node) ||
    parent.isUpdateExpression() ||
    parent.isUnaryExpression({ operator: 'delete' }) ||
    parent.isArrayPattern() ||
    parent.isRestElement() ||
    (parent.isObjectProperty() && parent.parentPath.isObjectPattern()) ||
    (parent.isAssignmentPattern() && parent.node.left === path.node) ||
    (parent.isForXStatement() && parent.node.left === path.node);
  return written ? null : property.name;
}

/** The bindings `pattern` destructures `field` into, or undefined when it may hide it. */
function getDestructuredFields(
  pattern: NodePath<t.ObjectPattern>,
  field: string
): Binding[] | undefined {
  const bindings: Binding[] = [];
  let rest = false;
  for (const property of pattern.node.properties) {
    if (t.isRestElement(property)) {
      rest = true;
      continue;
    }
    if (property.computed) return;
    const key = property.key;
    const name = t.isIdentifier(key)
      ? key.name
      : t.isStringLiteral(key)
        ? key.value
        : undefined;
    if (name !== field) continue;
    const value = t.isAssignmentPattern(property.value)
      ? property.value.left
      : property.value;
    if (!t.isIdentifier(value)) return;
    const binding = pattern.scope.getBinding(value.name);
    if (!binding) return;
    bindings.push(binding);
  }
  if (rest && !bindings.length) return;
  return bindings;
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

/**
 * Binding of `const alias = <init>` (or `let`/`var`) when `path` is that
 * declarator; processTagBinding warns where the alias is reassigned.
 */
function getAliasBinding(
  path: NodePath | null | undefined,
  init: t.Node
): Binding | undefined {
  if (
    !path?.isVariableDeclarator() ||
    path.node.init !== init ||
    !t.isIdentifier(path.node.id)
  ) {
    return;
  }
  return path.scope.getBinding(path.node.id.name);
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

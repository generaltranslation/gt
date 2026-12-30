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
  getArgumentIndex,
  getConfiguredTagKey,
  getKey,
  getPatternTarget,
  isReassigned,
  unconfiguredTagKey,
  type HelperFollower,
} from './followHelpers.js';
import {
  followSiteCallbacks,
  getFieldRead,
  isWriteTarget,
} from './objectValues.js';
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
  /** The fields of the referenced object that hold the tag, as in `options.t`. */
  fields?: readonly string[];
  /** Set when a caller's argument can replace the tag, so only uses read per caller are followed. */
  conditional?: boolean;
  /** Where an unfollowed use of an object holding the tag is reported. */
  reportAt?: t.Node;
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
  // helper({ t: useGT() })
  if (
    followObjectMember(created, undefined, {
      config,
      output,
      isMsg: false,
      follower,
      hookOwner,
    })
  ) {
    return;
  }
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
      () => unconfiguredTagKey
    )
  ) {
    return;
  }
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
  processTagBinding(binding, undefined, {
    config,
    output,
    isMsg: false,
    follower,
    hookOwner,
  });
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
      fields: next.fields,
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
  const [field] = context.fields ?? [];
  if (field !== undefined) {
    // A write to the field could replace the tag before any read.
    const writes = binding.referencePaths.filter((ref) => {
      const member = getFieldRead(ref);
      if (!member || !isWriteTarget(member)) return false;
      const key = getKey(member.node, member.scope);
      return key === undefined || key === field;
    });
    if (writes.length || binding.constantViolations.length) {
      for (const write of [...binding.constantViolations, ...writes]) {
        warnUntrackedTag(write.node, config, output);
      }
      return;
    }
  }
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
  const { config, output, follower } = context;
  if (context.fields?.length) {
    processObjectReference(ref, configuredOptions, context);
    return;
  }
  const optionsFile = context.optionsFile ?? config.file;
  const parent = ref.parentPath;
  // `typeof t` in a type has no runtime use.
  if (parent?.isTSTypeQuery()) return;
  if (!context.conditional) {
    if (processTagUse(ref, configuredOptions, context)) return;
  }
  const argument = unwrapTypeExpressions(ref);
  // const translate = t, const translate = t as GT
  const alias = getAliasBinding(argument.parentPath, argument.node);
  if (alias) {
    processTagBinding(alias, configuredOptions, context);
    return;
  }
  // const { t: tag = t } = options
  const defaulted = !configuredOptions && getDefaultBinding(argument);
  if (defaulted) {
    processTagBinding(defaulted, configuredOptions, {
      ...context,
      conditional: true,
    });
    return;
  }
  // { t }, { label: t }
  if (followObjectMember(argument, configuredOptions, context)) return;
  // helper(t), helper(t as GT)
  if (
    !context.conditional &&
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
        )
    )
  ) {
    return;
  }
  // options.render(t)
  if (followCallerCallbacks(argument, context)) return;
  // useCallback(..., [t]) only lists the tag as a dependency.
  if (isHookDependency(ref)) return;
  warnUntrackedTag(context.reportAt ?? ref.node, config, output);
}

/** Extracts or follows a use of the tag that does not depend on a caller's arguments. */
function processTagUse(
  ref: NodePath,
  configuredOptions: TagOptions | undefined,
  context: TagContext
): boolean {
  const { config, output, isMsg, follower } = context;
  const optionsFile = context.optionsFile ?? config.file;
  const parent = ref.parentPath;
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
    return true;
  }
  // t('Hello')
  if (!isMsg && parent && warnStringCall(parent, ref.node, config, output)) {
    return true;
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
      return true;
    }
    // msg('Save')
    if (isMsg && processMsgCall(parent, config, output)) {
      output.onMessage?.(
        config.file,
        parent.node,
        output.updates.slice(start),
        isMsg
      );
      return true;
    }
    // const save = t({ ...options }), const save = t({ ...options })!
    const configured = unwrapTypeExpressions(parent);
    const alias = getAliasBinding(configured.parentPath, configured.node);
    const configuredContext: TagContext = {
      ...context,
      optionsFile: config.file,
      configuredAt: parent.node,
      aliasPath: undefined,
    };
    if (alias) {
      // A configured tag is never configured again, so its aliases start a new path.
      processTagBinding(alias, parent.node.arguments, configuredContext);
      return true;
    }
    // helper({ t: t({ ...options }) })
    if (
      followObjectMember(configured, parent.node.arguments, configuredContext)
    ) {
      return true;
    }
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
          )
      )
    ) {
      return true;
    }
  }
  return false;
}

/** Follows the uses of an object that holds the tag at `context.fields`. */
function processObjectReference(
  ref: NodePath,
  options: TagOptions | undefined,
  context: TagContext
): void {
  const { config, output, follower } = context;
  const fields = context.fields ?? [];
  const optionsFile = context.optionsFile ?? config.file;
  const value = unwrapTypeExpressions(ref);
  const parent = value.parentPath;
  if (parent?.isTSTypeQuery()) return;
  // options.t, options[key]
  if (parent?.isMemberExpression() && parent.node.object === value.node) {
    const key = getKey(parent.node, parent.scope);
    if (key === fields[0]) {
      processTagReference(parent, options, {
        ...context,
        fields: fields.slice(1),
      });
      return;
    }
    if (key !== undefined) return;
  }
  // { nested: options }
  if (followObjectMember(value, options, context)) return;
  // const props = options
  const alias = getAliasBinding(parent, value.node);
  if (alias) {
    processTagBinding(alias, options, context);
    return;
  }
  // const { t } = options
  if (
    parent?.isVariableDeclarator() &&
    parent.node.init === value.node &&
    t.isObjectPattern(parent.node.id)
  ) {
    const target = getPatternTarget(parent.node.id, fields, parent.scope);
    if (target === null) return;
    const binding = target && parent.scope.getBinding(target.id.name);
    if (binding) {
      processTagBinding(binding, options, {
        ...context,
        fields: target.fields,
      });
      return;
    }
  }
  // helper(options)
  if (
    !context.conditional &&
    follower &&
    parent &&
    followTagArgument(
      parent,
      value.node,
      options,
      optionsFile,
      config.file,
      follower,
      context.hookOwner,
      () =>
        getOptionsKey(
          options,
          context.configuredAt ?? ref.node,
          optionsFile,
          context
        ),
      fields
    )
  ) {
    return;
  }
  if (isHookDependency(value)) return;
  warnUntrackedTag(context.reportAt ?? ref.node, config, output);
}

/**
 * Follows the object literal that `value` is a field of. False when the
 * object cannot be followed.
 */
function followObjectMember(
  value: NodePath,
  options: TagOptions | undefined,
  context: TagContext
): boolean {
  const member = value.parentPath;
  const object = member?.parentPath;
  if (
    !member?.isObjectProperty() ||
    member.node.value !== value.node ||
    !object?.isObjectExpression()
  )
    return false;
  const key = getKey(member.node, member.scope);
  if (key === undefined || key === '__proto__') return false;
  if (
    value.isIdentifier() &&
    isReassigned(value.scope.getBinding(value.node.name))
  ) {
    return false;
  }
  for (const later of member.getAllNextSiblings()) {
    if (later.isSpreadElement()) return false;
    const laterKey = getKey(later.node as t.ObjectMember, later.scope);
    if (laterKey === undefined || laterKey === key) return false;
  }
  const fields = [key, ...(context.fields ?? [])];
  // helper({ ...props, t: t({ ...options }) }) is followed only into a local function that destructures `t`.
  if (
    options ||
    member.getAllPrevSiblings().some((earlier) => earlier.isSpreadElement())
  ) {
    const { config, follower } = context;
    const optionsFile = context.optionsFile ?? config.file;
    return (
      !!follower &&
      !context.conditional &&
      fields.length === 1 &&
      followTagArgument(
        object.parentPath,
        object.node,
        options,
        optionsFile,
        config.file,
        follower,
        context.hookOwner,
        () =>
          getOptionsKey(
            options,
            context.configuredAt ?? value.node,
            optionsFile,
            context
          ),
        fields,
        true
      )
    );
  }
  processTagReference(object, options, {
    ...context,
    fields,
    reportAt: context.reportAt ?? value.node,
  });
  return true;
}

/** `tag` in `const { t: tag = <tag> } = options`, which holds the tag when a caller leaves `t` out. */
function getDefaultBinding(path: NodePath): Binding | undefined {
  const pattern = path.parentPath;
  if (
    !pattern?.isAssignmentPattern() ||
    pattern.node.right !== path.node ||
    !t.isIdentifier(pattern.node.left) ||
    !pattern.parentPath.isObjectProperty() ||
    !pattern.parentPath.parentPath.isObjectPattern()
  ) {
    return;
  }
  return pattern.scope.getBinding(pattern.node.left.name);
}

/** Follows `argument` into a callback that the callers of its function supply. */
function followCallerCallbacks(
  argument: NodePath,
  context: TagContext
): boolean {
  const call = argument.parentPath;
  const { follower, config } = context;
  if (!follower || !call?.isCallExpression()) return false;
  const index = getArgumentIndex(call, argument.node);
  if (index === undefined) return false;
  return followSiteCallbacks(call, argument, index, config.file, follower);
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

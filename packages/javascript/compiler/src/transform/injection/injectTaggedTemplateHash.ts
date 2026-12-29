import type { NodePath, Scope } from '@babel/traverse';
import * as t from '@babel/types';
import type { MessageTree } from '@generaltranslation/icu';
import {
  templateToMessage,
  FALLBACK_BRANCH_KEY,
  PLURAL_CATEGORIES,
  DATE_TIME_CONTEXT_OPTIONS,
  NUMBER_CONTEXT_OPTIONS,
  type TemplateBranch,
  type TemplateFragment,
  type TemplateHole,
} from '@generaltranslation/icu/internal';
import {
  hashSource,
  type MessageTreeHashMetadata,
} from 'generaltranslation/id';
import {
  isGTMessageHelperName,
  isGTMessageImportSource,
  type GTMessageHelperName,
} from 'generaltranslation/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { TRANSLATION_OPTION_KEYS } from '../../utils/constants/gt/constants';
import { buildPrecomputedCall, type Binding } from './precomputeMessage';

type OptionKey = keyof MessageTreeHashMetadata;

// Mirror of the CLI walker in
// packages/javascript/cli/src/react/jsx/utils/stringParsing/extractMessageTrees/templateVariants.ts;
// test-fixtures/message-tree-wire-format.json keeps both on the same hashes.

/** Thrown when a template is not plainly static; the runtime hashes it. */
function nonStatic(reason = 'Non-static tagged template'): never {
  throw new Error(reason);
}

/**
 * Rewrites a statically analyzable tagged template so the runtime
 * skips hashing: t`...` -> t({ $_hash })`...` and
 * t({ context })`...` -> t({ context, $_hash })`...`, for an imported `t`
 * or `msg` and for the result of `const t = useGT()` / `const t = await getGT()`.
 *
 * Where `precompute` returns true, a `t` template becomes a call that passes
 * its message, built here (see buildPrecomputedCall): t`Hello, ${{ name }}!` ->
 * t({ $_hash, $_tree }, { name }). `msg` templates, and templates whose
 * values the call could evaluate differently, keep the form above.
 * `precompute` is called only for a static `t` template.
 *
 * `onHash` is called with the hash and the tree of each rewritten template,
 * in either form, and whether it is a `msg`, which `m()` renders away from
 * its call site. It returns what the call site passes as its `$_hash`.
 *
 * `onRuntimeTree` is called for each template that is left to the runtime to
 * hash, with the tree it builds there when each value the compiler cannot be
 * sure of is a primitive, or with undefined when nothing says what it
 * builds, as with `derive()`.
 * Returns whether the template was rewritten.
 */
export function injectTaggedTemplateHash(
  path: NodePath<t.TaggedTemplateExpression>,
  onHash?: (hash: string, isMsg: boolean, tree: MessageTree) => string,
  precompute: () => boolean = () => false,
  onRuntimeTree?: (tree: MessageTree | undefined) => void
): boolean {
  const { tag, quasi } = path.node;
  const callee = t.isCallExpression(tag) ? tag.callee : tag;
  const kind = t.isIdentifier(callee)
    ? getMessageTagKind(callee.name, path.scope)
    : undefined;
  if (!kind) return false;
  let hash: string;
  let metadata: MessageTreeHashMetadata;
  let template: StaticTemplate;
  try {
    metadata = t.isCallExpression(tag)
      ? parseHashMetadata(tag.arguments, 'inject')
      : {};
    template = buildStaticTemplate(quasi, path.scope, false);
    hash = hashSource({
      source: template.tree,
      dataFormat: 'MESSAGE_TREE',
      ...metadata,
    });
  } catch {
    // Non-static or invalid (e.g. a reserved `_gt_` name): skip only this
    // template; the runtime hashes it and reports any error.
    onRuntimeTree?.(getLikelyRuntimeTree(path));
    return false;
  }
  const passed = onHash?.(hash, kind === 'msg', template.tree) ?? hash;
  // msg templates are rendered by m() away from their call site.
  if (kind === 'gt' && precompute()) {
    const call = buildPrecomputedCall({
      callee: callee as t.Identifier,
      hash: passed,
      metadata,
      tree: template.tree,
      bindings: template.bindings,
    });
    if (call) {
      path.replaceWith(call);
      return true;
    }
  }
  const hashProperty = t.objectProperty(
    t.identifier(TRANSLATION_OPTION_KEYS.$_hash),
    t.stringLiteral(passed)
  );
  if (t.isCallExpression(tag)) {
    (tag.arguments[0] as t.ObjectExpression).properties.push(hashProperty);
  } else {
    path.node.tag = t.callExpression(tag, [t.objectExpression([hashProperty])]);
  }
  return true;
}

/**
 * The tree the runtime builds for a template the compiler does not hash,
 * when each value it cannot prove a primitive is one. Undefined when the
 * template has no such reading.
 */
function getLikelyRuntimeTree(
  path: NodePath<t.TaggedTemplateExpression>
): MessageTree | undefined {
  try {
    return buildStaticTemplate(path.node.quasi, path.scope, true).tree;
  } catch {
    return undefined;
  }
}

/**
 * `gt` for `t` imported from a GT message source or
 * `const t = [await] useGT/getGT()`, and `msg` for an imported `msg`.
 */
function getMessageTagKind(
  name: string,
  scope: Scope
): 'gt' | 'msg' | undefined {
  const helper = getHelperName(name, scope);
  if (helper === 't') return 'gt';
  if (helper === 'msg') return 'msg';
  const binding = scope.getBinding(name);
  if (
    !binding?.constant ||
    !binding.path.isVariableDeclarator() ||
    !t.isIdentifier(binding.path.node.id)
  ) {
    return;
  }
  // A file read before TypeScript is compiled may assert the type of either: (await getGT()) as GT
  let init = binding.path.node.init && unwrapTypeScript(binding.path.node.init);
  if (t.isAwaitExpression(init)) init = unwrapTypeScript(init.argument);
  if (!t.isCallExpression(init) || !t.isIdentifier(init.callee)) return;
  const hook = getHelperName(init.callee.name, binding.path.scope);
  return hook === 'useGT' || hook === 'getGT' ? 'gt' : undefined;
}

/** Original name of a helper imported from a GT message source. */
function getHelperName(
  name: string,
  scope: Scope
): GTMessageHelperName | undefined {
  const binding = scope.getBinding(name);
  if (
    !binding?.path.isImportSpecifier() ||
    !binding.path.parentPath.isImportDeclaration() ||
    !isGTMessageImportSource(binding.path.parentPath.node.source.value)
  ) {
    return;
  }
  const { imported } = binding.path.node;
  const importedName = t.isIdentifier(imported)
    ? imported.name
    : imported.value;
  return isGTMessageHelperName(importedName) ? importedName : undefined;
}

function parseHashMetadata(
  args: t.CallExpression['arguments'],
  mode: 'inject' | 'extract'
): MessageTreeHashMetadata {
  const [argument] = args;
  const options =
    argument && mode === 'extract' ? unwrapTypeScript(argument) : argument;
  if (args.length !== 1 || !t.isObjectExpression(options)) {
    nonStatic('Expected one message options object literal');
  }
  const metadata: MessageTreeHashMetadata = {};
  for (const property of options.properties) {
    if (
      !t.isObjectProperty(property) ||
      (mode === 'inject' && !t.isIdentifier(property.key))
    ) {
      nonStatic();
    }
    const value =
      mode === 'extract' ? unwrapTypeScript(property.value) : property.value;
    switch (getPropertyKey(property)) {
      case 'context' satisfies OptionKey:
        metadata.context = getStaticText(value);
        break;
      case 'maxChars' satisfies OptionKey: {
        const maxChars = getNumber(value);
        if (maxChars == null || !Number.isInteger(maxChars)) nonStatic();
        metadata.maxChars = mode === 'extract' ? Math.abs(maxChars) : maxChars;
        break;
      }
      case 'requiresReview' satisfies OptionKey:
        if (!t.isBooleanLiteral(value)) nonStatic();
        metadata.requiresReview = value.value;
        break;
      default:
        nonStatic();
    }
  }
  return metadata;
}

type Extraction = {
  resolveHelper: (local: string) => string | undefined;
  resolveVariable: (local: string) => t.Expression | null | undefined;
  derive: (argument: t.Node) => TemplateHole;
};

type TemplateContext = { bindings: Binding[] } & (
  | { scope: Scope; assumesPrimitives: boolean }
  | Extraction
);

export function readMessageTemplate(
  { tag, quasi }: t.TaggedTemplateExpression,
  extraction: Extraction
) {
  const target = unwrapTypeScript(tag);
  const callee = t.isCallExpression(target) ? target.callee : target;
  if (!t.isIdentifier(callee) && !t.isMemberExpression(callee)) {
    nonStatic('Expected a native message tag');
  }
  const metadata = t.isCallExpression(target)
    ? parseHashMetadata(target.arguments, 'extract')
    : {};
  return {
    metadata,
    fragment: templateFragment(quasi, { ...extraction, bindings: [] }),
  };
}

function helperName(
  expression: t.Node,
  context: TemplateContext
): GTMessageHelperName | undefined {
  if ('scope' in context) {
    return t.isIdentifier(expression)
      ? getHelperName(expression.name, context.scope)
      : undefined;
  }
  const node = unwrapTypeScript(expression);
  let local: string;
  if (t.isIdentifier(node)) local = node.name;
  else if (
    t.isMemberExpression(node) &&
    !node.computed &&
    t.isIdentifier(node.object) &&
    t.isIdentifier(node.property)
  ) {
    local = `${node.object.name}.${node.property.name}`;
  } else return;
  const name = context.resolveHelper(local);
  if (name === 'dyn' || name === 'tx') nonStatic();
  return name && isGTMessageHelperName(name) ? name : undefined;
}

type StaticTemplate = TemplateFragment & {
  tree: MessageTree;
  /** The values the template binds, in the order it evaluates them. */
  bindings: Binding[];
};

/** A static template's tree, with the expression of each of its variables. */
function buildStaticTemplate(
  quasi: t.TemplateLiteral,
  scope: Scope,
  assumesPrimitives: boolean
): StaticTemplate {
  const bindings: Binding[] = [];
  const fragment = templateFragment(quasi, {
    scope,
    assumesPrimitives,
    bindings,
  });
  const built = templateToMessage(fragment.strings, fragment.holes);
  // The builder numbers each value without a name, in tree order.
  for (const [name, binding] of built.values) (binding as Binding).name = name;
  return { ...fragment, tree: built.tree, bindings };
}

function templateFragment(
  quasi: t.TemplateLiteral,
  context: TemplateContext
): TemplateFragment {
  return {
    strings: quasi.quasis.map(({ value }) => value.cooked ?? nonStatic()),
    holes: quasi.expressions.map((expression) => getHole(expression, context)),
  };
}

function getHole(
  hole: t.Expression | t.TSType,
  context: TemplateContext
): TemplateHole {
  const expression = unwrapTypeScript(hole);
  if (helperName(expression, context) === 'n') return { kind: 'pound' };
  const fragment = getFragment(expression, context);
  if (fragment) return { kind: 'fragment', ...fragment };
  const call = t.isCallExpression(expression) ? expression : undefined;
  const helper = call && helperName(call.callee, context);
  const args = call?.arguments ?? [];
  switch (helper) {
    case 'derive': {
      const [argument] = args;
      if (
        !('derive' in context) ||
        args.length !== 1 ||
        !t.isExpression(argument)
      ) {
        nonStatic('derive() needs one finite string expression');
      }
      return context.derive(argument);
    }
    case 'plural':
    case 'ordinal':
    case 'select': {
      const [variable, branchesArg] = args;
      if (args.length !== 2 || !t.isObjectExpression(branchesArg)) nonStatic();
      const binding = getHoleVariable(variable, context);
      const branches: Record<string, TemplateBranch> = {};
      const checkPlural = 'resolveHelper' in context && helper !== 'select';
      for (const property of branchesArg.properties) {
        const key = getPropertyKey(property);
        if (checkPlural && key[0] !== '=' && !PLURAL_CATEGORIES.has(key)) {
          nonStatic(`Invalid ${helper}() branch: ${key}`);
        }
        branches[key] = getBranch(
          (property as t.ObjectProperty).value,
          context
        );
      }
      if (checkPlural && !(FALLBACK_BRANCH_KEY in branches)) {
        nonStatic(`${helper}() needs an other branch`);
      }
      // ordinal() builds the tree node named after ICU's keyword.
      const kind = helper === 'ordinal' ? 'selectordinal' : helper;
      return { kind, name: binding.name, value: binding, branches };
    }
    case 'num':
    case 'date':
    case 'time': {
      if (args.length < 1 || args.length > 2) nonStatic();
      const binding = getHoleVariable(args[0], context);
      // num() builds the tree node named after ICU's keyword.
      const kind = helper === 'num' ? 'number' : helper;
      const options = args[1] && getIntlOptions(args[1], kind, binding);
      return {
        kind,
        name: binding.name,
        value: binding,
        ...(options && { options }),
      } as TemplateHole;
    }
    default: {
      if (helper !== undefined) nonStatic();
      const binding = getHoleVariable(hole, context);
      return binding.name === undefined
        ? { kind: 'anonymous', value: binding }
        : { kind: 'argument', name: binding.name };
    }
  }
}

/**
 * `path` holds only the bindings being resolved, which stops cycles while
 * sibling reads of a binding each check it. That rechecking doubles per level
 * in chains like `const v2 = flag ? v1 : v1`, so past the lookup budget the
 * template is left to the runtime.
 */
type Walk = { path: Set<t.Node>; lookupsLeft: number };

// Real alias chains take a handful of lookups; this stops only pathological ones.
const MAX_BINDING_LOOKUPS = 1000;

function newWalk(): Walk {
  return { path: new Set(), lookupsLeft: MAX_BINDING_LOOKUPS };
}

/** Strips TypeScript-only wrappers (as, satisfies, !, <Type>) and parentheses. */
export function unwrapTypeScript(node: t.Node): t.Node {
  while (
    t.isTSAsExpression(node) ||
    t.isTSSatisfiesExpression(node) ||
    t.isTSNonNullExpression(node) ||
    t.isTSTypeAssertion(node) ||
    t.isParenthesizedExpression(node)
  ) {
    node = node.expression;
  }
  return node;
}

const LOGICAL_ASSIGNMENTS = new Set(['??=', '||=', '&&=']);

/**
 * Whether a value is surely a primitive, which the runtime numbers as an
 * unnamed `_gt_N` variable; `new Date()` counts too, as the runtime reads any
 * Date as unnamed. Anything else is left to the runtime, which hashes the tree
 * it builds: an object is a named `{ name: value }` variable there and a
 * placeholder expands, so guessing would inject a key with no translation.
 * That includes values Babel cannot see into, such as parameters, call
 * results, destructured values and property reads, which may be either.
 */
function isPrimitive(node: t.Node, scope: Scope, walk: Walk): boolean {
  const value = unwrapTypeScript(node);
  if (t.isLiteral(value)) return !t.isRegExpLiteral(value);
  // Every unary, binary and update operator returns a primitive.
  if (
    t.isUnaryExpression(value) ||
    t.isBinaryExpression(value) ||
    t.isUpdateExpression(value)
  ) {
    return true;
  }
  // getBinding, not hasBinding, which also counts globals such as Date.
  if (t.isNewExpression(value)) {
    return (
      t.isIdentifier(value.callee, { name: 'Date' }) &&
      !scope.getBinding('Date')
    );
  }
  if (t.isConditionalExpression(value)) {
    return (
      isPrimitive(value.consequent, scope, walk) &&
      isPrimitive(value.alternate, scope, walk)
    );
  }
  if (t.isLogicalExpression(value)) {
    return (
      isPrimitive(value.left, scope, walk) &&
      isPrimitive(value.right, scope, walk)
    );
  }
  if (t.isSequenceExpression(value)) {
    return isPrimitive(value.expressions.at(-1)!, scope, walk);
  }
  if (t.isAssignmentExpression(value)) {
    // `a ??= b`, `a ||= b` and `a &&= b` are `a` or `b`; `a = b` is `b`; the
    // others, like `a += b`, compute a primitive.
    if (LOGICAL_ASSIGNMENTS.has(value.operator)) {
      return (
        isPrimitive(value.left, scope, walk) &&
        isPrimitive(value.right, scope, walk)
      );
    }
    return value.operator !== '=' || isPrimitive(value.right, scope, walk);
  }
  if (!t.isIdentifier(value)) return false;
  if (value.name === 'undefined') return !scope.getBinding('undefined');
  // An alias of `n` would read as an unnamed value instead of `#`.
  if (getHelperName(value.name, scope) !== undefined) return false;
  return everyAssignedValue(value, scope, walk);
}

/**
 * Whether every value a local `let`/`const`/`var` holds is a primitive: its
 * initializer and each assignment. Parameters, imports, destructured
 * variables and for...of variables are not proven.
 */
function everyAssignedValue(
  node: t.Identifier,
  scope: Scope,
  walk: Walk
): boolean {
  const binding = scope.getBinding(node.name);
  const declarator = binding?.path.node;
  if (
    // A direct eval() can assign any local without Babel seeing it.
    scope.hasGlobal('eval') ||
    !binding ||
    !t.isVariableDeclarator(declarator) ||
    !t.isIdentifier(declarator.id) ||
    // `for (const item of items)` has no initializer but holds each item.
    // for...in is fine: its keys are strings.
    binding.path.parentPath?.parentPath?.isForOfStatement()
  ) {
    return false;
  }
  // A cycle adds no value of its own: each one comes from an assignment
  // checked where the cycle started.
  if (walk.path.has(declarator)) return true;
  if (--walk.lookupsLeft < 0) nonStatic();
  walk.path.add(declarator);
  const proven =
    (!declarator.init ||
      isPrimitive(declarator.init, binding.path.scope, walk)) &&
    binding.constantViolations.every((violation) =>
      violation.isUpdateExpression()
        ? true
        : violation.isAssignmentExpression() &&
          t.isIdentifier(violation.node.left) &&
          isPrimitive(violation.node, violation.scope, walk)
    );
  walk.path.delete(declarator);
  return proven;
}

function getBranch(node: t.Node, context: TemplateContext): TemplateBranch {
  const value = 'scope' in context ? node : unwrapTypeScript(node);
  if (t.isStringLiteral(value) || t.isTemplateLiteral(value)) {
    return getStaticText(value);
  }
  return getFragment(value, context) ?? nonStatic();
}

/**
 * An inline part`...`; undefined otherwise. Fragments referenced through an
 * identifier are left to the runtime: the object can be mutated before use.
 */
function getFragment(
  node: t.Node,
  context: TemplateContext
): TemplateFragment | undefined {
  if (
    !t.isTaggedTemplateExpression(node) ||
    helperName(node.tag, context) !== 'part'
  ) {
    return;
  }
  return templateFragment(node.quasi, context);
}

/**
 * The value a helper formats: named, like plural({ count }, ...), or passed
 * directly, like plural(count, ...), which the builder numbers as `_gt_N`.
 */
function getHoleVariable(
  node: t.Node | undefined,
  context: TemplateContext
): Binding {
  const value = node && unwrapTypeScript(node);
  const stored =
    'resolveVariable' in context && t.isIdentifier(value)
      ? context.resolveVariable(value.name)
      : undefined;
  let binding: Binding;
  if (stored !== undefined && t.isIdentifier(value)) {
    try {
      binding = getNamedBinding(stored);
    } catch {
      nonStatic(
        createDiagnosticMessage({
          whatHappened: `Cannot determine the variable name in "${value.name}"`,
          fix: 'Write the variable inline as an object with one static key',
        })
      );
    }
  } else if (!t.isExpression(value) || t.isObjectExpression(value)) {
    binding = getNamedBinding(value);
  } else {
    // An object here is a { name: value } binding at runtime.
    if (
      'scope' in context &&
      !context.assumesPrimitives &&
      !isPrimitive(value, context.scope, newWalk())
    ) {
      nonStatic();
    }
    binding = { value: node as t.Expression };
  }
  if ('resolveHelper' in context) assertPlainValue(binding.value, context);
  context.bindings.push(binding);
  return binding;
}

// SFC values have no type checker, so reject only shapes visible in the expression.
function assertPlainValue(node: t.Node, context: TemplateContext): void {
  const value = unwrapTypeScript(node);
  if (t.isConditionalExpression(value)) {
    assertPlainValue(value.consequent, context);
    assertPlainValue(value.alternate, context);
  } else if (t.isLogicalExpression(value)) {
    assertPlainValue(value.left, context);
    assertPlainValue(value.right, context);
  } else if (
    t.isObjectExpression(value) ||
    t.isArrayExpression(value) ||
    t.isRegExpLiteral(value) ||
    t.isFunction(value) ||
    t.isTaggedTemplateExpression(value) ||
    (t.isNewExpression(value) &&
      !t.isIdentifier(value.callee, { name: 'Date' })) ||
    helperName(
      t.isCallExpression(value) || t.isOptionalCallExpression(value)
        ? value.callee
        : value,
      context
    ) !== undefined
  ) {
    nonStatic('Expected a plain value, not an object or a message helper');
  }
}

function getNamedBinding(node: t.Node | null | undefined): Binding {
  if (!t.isObjectExpression(node) || node.properties.length !== 1) {
    nonStatic();
  }
  const property = node.properties[0];
  return {
    name: getPropertyKey(property),
    value: (property as t.ObjectProperty).value as t.Expression,
  };
}

function getPropertyKey(
  property: t.ObjectExpression['properties'][number] | undefined
): string {
  if (!t.isObjectProperty(property) || property.computed) nonStatic();
  const { key } = property;
  const name = t.isIdentifier(key)
    ? key.name
    : t.isStringLiteral(key)
      ? key.value
      : t.isNumericLiteral(key)
        ? String(key.value)
        : nonStatic();
  // A literal __proto__ key sets the prototype instead of a property.
  if (name === '__proto__') nonStatic();
  return name;
}

export function getStaticText(node: t.Node): string {
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node) && node.expressions.length === 0) {
    const cooked = node.quasis[0]?.value.cooked;
    if (cooked != null) return cooked;
  }
  nonStatic();
}

function getNumber(node: t.Node): number | undefined {
  if (t.isNumericLiteral(node)) return node.value;
  if (
    t.isUnaryExpression(node) &&
    node.operator === '-' &&
    t.isNumericLiteral(node.argument)
  ) {
    return -node.argument.value;
  }
}

/**
 * Flat Intl options object with literal values. Formatting context is not
 * part of the tree, so it is left out and may be any expression.
 */
function getIntlOptions(
  node: t.Node,
  kind: 'number' | 'date' | 'time',
  binding: Binding
): Record<string, string | number | boolean> {
  if (!t.isObjectExpression(node)) nonStatic();
  const contextKeys: readonly string[] =
    kind === 'number' ? NUMBER_CONTEXT_OPTIONS : DATE_TIME_CONTEXT_OPTIONS;
  const options: Record<string, string | number | boolean> = {};
  for (const property of node.properties) {
    const key = getPropertyKey(property);
    const value = (property as t.ObjectProperty).value;
    if (contextKeys.includes(key)) {
      (binding.context ??= []).push({ key, value: value as t.Expression });
      continue;
    }
    const number = getNumber(value);
    if (number != null) options[key] = number;
    else if (t.isBooleanLiteral(value)) options[key] = value.value;
    else options[key] = getStaticText(value);
  }
  return options;
}

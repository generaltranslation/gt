import type { Binding, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import {
  FALLBACK_BRANCH_KEY,
  PLURAL_CATEGORIES,
  type TemplateBranch,
  type BranchingKind,
  type TemplateFragment,
  type TemplateHole,
} from '@generaltranslation/icu/internal';
import { DERIVE_FUNCTION } from '../../constants.js';
import { product } from './combinations.js';
import { NonStaticMessageError } from './diagnostics.js';
import { getHelperName } from './imports.js';
import {
  getIntlOptions,
  getPropertyKey,
  getStaticText,
  getVariableName,
  skipProtoSetter,
  isTypeWrapper,
} from './staticValues.js';
import {
  assertPlainValue,
  assertSelectCovered,
  deriveVariants,
} from './typedValues.js';
import type { TreeContext } from './types.js';

// The compiler's tagged-template hash injection mirrors this walker without
// derive(); test-fixtures/message-tree-wire-format.json keeps both on the same
// hashes.

export function templateVariants(
  quasi: NodePath<t.TemplateLiteral>,
  context: TreeContext
): TemplateFragment[] {
  const strings = quasi.node.quasis.map((element) => {
    if (element.value.cooked == null) {
      throw new NonStaticMessageError(
        'the template contains an invalid escape sequence',
        element
      );
    }
    return element.value.cooked;
  });
  const holeLists = quasi
    .get('expressions')
    .map((expression) => holeVariants(expression, context));
  return product(holeLists, quasi.node).map((holes) => ({ strings, holes }));
}

/** Strips type-only wrappers (as, satisfies, !, <T>) and parentheses. */
function unwrapTypeScriptPath(path: NodePath): NodePath {
  while (isTypeWrapper(path.node) || path.isParenthesizedExpression()) {
    // A union of wrapper paths types get() as a path or array; each wrapper
    // holds a single expression.
    path = path.get('expression') as NodePath<t.Expression>;
  }
  return path;
}

function variableObject(
  path: NodePath,
  context: TreeContext
): t.ObjectExpression | undefined {
  if (path.isObjectExpression()) return path.node;
  const { vue } = context.config;
  if (!vue || !path.isIdentifier()) return;
  const binding = path.scope.getBinding(path.node.name);
  if (!binding) return;
  if (!vue.variables.has(binding)) {
    vue.variables.set(binding, storedVariable(binding, context));
  }
  return vue.variables.get(binding);
}

function isMessageTag(path: NodePath, { config }: TreeContext): boolean {
  const tag = path.isCallExpression() ? path.get('callee') : path;
  const name = getHelperName(tag, config);
  if (name === 'msg' || name === 't' || name === 'part') return true;
  if (!tag.isIdentifier()) return false;
  const local = tag.scope.getBinding(tag.node.name);
  if (!local?.constant || !local.path.isVariableDeclarator()) return false;
  const init = local.path.get('init');
  const call = init.isAwaitExpression() ? init.get('argument') : init;
  if (!call.isCallExpression()) return false;
  const hook = getHelperName(call.get('callee'), config);
  return hook === 'useGT' || hook === 'getGT';
}

function storedVariable(
  binding: Binding,
  context: TreeContext
): t.ObjectExpression | undefined {
  if (
    binding.kind !== 'const' ||
    !binding.constant ||
    !binding.path.isVariableDeclarator() ||
    !t.isIdentifier(binding.path.node.id)
  )
    return;
  const initializer = binding.path.get('init');
  if (!initializer.isExpression()) return;
  const init = unwrapTypeScriptPath(initializer);
  if (!init.isObjectExpression()) return;

  // A const object can still gain or lose keys through another reference.
  for (const ref of binding.referencePaths) {
    const parent = ref.parentPath;
    if (
      parent?.isMemberExpression() &&
      parent.node.object === ref.node &&
      parent.parentPath.isVariableDeclarator() &&
      parent.parentPath.node.init === parent.node
    )
      continue;
    if (
      parent?.isTemplateLiteral() &&
      parent.parentPath.isTaggedTemplateExpression() &&
      isMessageTag(parent.parentPath.get('tag'), context)
    )
      continue;
    if (parent?.isCallExpression() && parent.node.arguments[0] === ref.node) {
      const helper = getHelperName(parent.get('callee'), context.config);
      if (
        helper &&
        ['num', 'date', 'time', 'plural', 'ordinal', 'select'].includes(helper)
      )
        continue;
    }
    return;
  }
  return init.node;
}

function holeVariants(
  hole: NodePath<t.Expression | t.TSType>,
  context: TreeContext
): TemplateHole[] {
  const expression = unwrapTypeScriptPath(hole);
  const object = variableObject(expression, context);
  if (object) {
    return [{ kind: 'argument', name: getVariableName(object) }];
  }
  if (getHelperName(expression, context.config) === 'n') {
    return [{ kind: 'pound' }];
  }
  const fragments = fragmentVariants(expression, context);
  if (fragments) {
    return fragments.map((fragment) => ({ kind: 'fragment', ...fragment }));
  }
  if (expression.isCallExpression()) {
    const callee = expression.get('callee');
    const helper = getHelperName(callee, context.config);
    const args = expression.get('arguments');
    switch (helper) {
      case 'plural':
      case 'ordinal':
      case 'select':
        return branchHoleVariants(helper, expression, context);
      case 'num':
      case 'date':
      case 'time': {
        if (args.length < 1 || args.length > 2) {
          throw new NonStaticMessageError(
            `${helper}() takes a variable and optional Intl options`,
            expression.node
          );
        }
        const variable = getHoleVariable(args[0], context);
        // num() builds the tree node named after ICU's keyword.
        const kind = helper === 'num' ? 'number' : helper;
        const options = args[1] && getIntlOptions(args[1].node, kind, context);
        return [
          {
            kind,
            ...variable,
            ...(options && { options }),
          } as TemplateHole,
        ];
      }
      case DERIVE_FUNCTION:
        context.usesDerive = true;
        // Derived text is static, so it reads as if written in the template.
        return deriveVariants(expression.node, context).map((value) => ({
          kind: 'fragment',
          strings: [value],
          holes: [],
        }));
    }
  }
  assertPlainValue(
    expression.node,
    context,
    'Write ${{ name }} or the helper call inside the template',
    { allowDate: false }
  );
  return [{ kind: 'anonymous' }];
}

/**
 * The value a helper formats: named, like plural({ count }, ...), or passed
 * directly, like plural(count, ...), which the builder numbers as `_gt_N`.
 */
function getHoleVariable(
  path: NodePath | undefined,
  context: TreeContext
): { name?: string } {
  const expression = path && unwrapTypeScriptPath(path);
  const value =
    expression && (variableObject(expression, context) ?? expression.node);
  if (!t.isExpression(value) || t.isObjectExpression(value)) {
    return { name: getVariableName(value) };
  }
  assertPlainValue(
    value,
    context,
    'Name the value, like plural({ count }, ...), or pass a plain value',
    { allowDate: true }
  );
  return {};
}

function branchHoleVariants(
  helper: 'plural' | 'ordinal' | 'select',
  call: NodePath<t.CallExpression>,
  context: TreeContext
): TemplateHole[] {
  // ordinal() builds the tree node named after ICU's keyword.
  const kind: BranchingKind = helper === 'ordinal' ? 'selectordinal' : helper;
  const args = call.get('arguments');
  const [variable, branchesArg] = args;
  if (
    args.length !== 2 ||
    variable === undefined ||
    !branchesArg?.isObjectExpression()
  ) {
    throw new NonStaticMessageError(
      `the ${helper}() branches are not an object literal`,
      branchesArg?.node ?? call.node
    );
  }
  const holeVariable = getHoleVariable(variable, context);
  const keys: string[] = [];
  const branchLists: TemplateBranch[][] = [];
  for (const property of branchesArg.get('properties')) {
    if (skipProtoSetter(property.node, context)) continue;
    const key = getPropertyKey(property.node);
    // The tree builder checks an exact =N key.
    if (kind !== 'select' && key[0] !== '=' && !PLURAL_CATEGORIES.has(key)) {
      throw new NonStaticMessageError(
        `${helper}() has the branch ${key}, which is not a plural category`,
        property.node,
        undefined,
        `Use ${[...PLURAL_CATEGORIES].join(', ')}, or an exact number like =0`
      );
    }
    keys.push(key);
    // getPropertyKey throws for anything but an ObjectProperty.
    const value = (property as NodePath<t.ObjectProperty>).get('value');
    branchLists.push(branchVariants(value, context));
  }
  if (kind === 'select' && !keys.includes(FALLBACK_BRANCH_KEY)) {
    const named = variableObject(unwrapTypeScriptPath(variable), context);
    assertSelectCovered(
      // getHoleVariable() checked that an object has one static property.
      // shortcut: an `as T` around the object can retype the property, which
      // is read from its value instead; follow T if such a select shows up.
      t.isObjectExpression(named)
        ? (named.properties[0] as t.ObjectProperty).value
        : // Passed directly, `role as 'admin'` is typed by its assertion.
          variable.node,
      keys,
      branchesArg.node,
      context
    );
  }
  return product(branchLists, call.node).map((branches) => ({
    kind,
    ...holeVariable,
    branches: Object.fromEntries(keys.map((key, i) => [key, branches[i]])),
  }));
}

function branchVariants(
  path: NodePath,
  context: TreeContext
): TemplateBranch[] {
  const valuePath = unwrapTypeScriptPath(path);
  const value = valuePath.node;
  if (t.isStringLiteral(value) || t.isTemplateLiteral(value)) {
    if (t.isTemplateLiteral(value) && value.expressions.length > 0) {
      throw new NonStaticMessageError(
        'a branch template literal has values but is not part`...`, so the runtime would render them as text',
        value,
        undefined,
        'Write branches with values as part`...`'
      );
    }
    return [getStaticText(value, 'a branch')];
  }
  const fragments = fragmentVariants(valuePath, context);
  if (!fragments) {
    throw new NonStaticMessageError(
      'a branch is not a string literal or part`...`',
      value
    );
  }
  return fragments;
}

/**
 * Variants of a part`...` template, inline or through a same-file
 * `const x = part`...``. Returns undefined when the node is neither.
 */
function fragmentVariants(
  path: NodePath,
  context: TreeContext
): TemplateFragment[] | undefined {
  if (path.isTaggedTemplateExpression()) {
    if (getHelperName(path.get('tag'), context.config) !== 'part') return;
    return templateVariants(path.get('quasi'), context);
  }
  if (!path.isIdentifier()) return;
  const binding = path.scope.getBinding(path.node.name);
  // A destructured name holds only part of the initializer.
  if (
    binding?.kind !== 'const' ||
    !binding.path.isVariableDeclarator() ||
    !t.isIdentifier(binding.path.node.id)
  ) {
    return;
  }
  const init = binding.path.get('init');
  if (
    !init.isTaggedTemplateExpression() ||
    getHelperName(init.get('tag'), context.config) !== 'part'
  ) {
    return;
  }
  if (context.resolvingParts.has(init.node)) {
    throw new NonStaticMessageError('a part`...` refers to itself', path.node);
  }
  context.resolvingParts.add(init.node);
  try {
    return templateVariants(init.get('quasi'), context);
  } finally {
    context.resolvingParts.delete(init.node);
  }
}

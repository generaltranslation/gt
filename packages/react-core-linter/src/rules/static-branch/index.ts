/**
 * Static branch rule for plural, ordinal, and select.
 *
 * A branch is extracted as written, so it must be static text or a part`...`
 * template. A plain template literal with values turns them into text before
 * plural() sees it, so the message never matches a translation. TypeScript
 * catches most of these; this rule also catches the ones it cannot see, such
 * as constant values and branches read from a variable.
 */

import {
  ASTUtils,
  AST_NODE_TYPES,
  ESLintUtils,
  TSESTree,
} from '@typescript-eslint/utils';
import type {
  RuleContext,
  RuleFixer,
} from '@typescript-eslint/utils/ts-eslint';
import {
  isGTMessageImportSource,
  type GTMessageHelperName,
} from 'generaltranslation/internal';
import { RULE_URL } from '../../utils/constants.js';

const createRule = ESLintUtils.RuleCreator((name) => `${RULE_URL}${name}`);

type MessageIds = 'needsPart' | 'notStatic' | 'wrapInPart';
type Options = [{ autoInsertPart?: boolean }];
type Context = Readonly<RuleContext<MessageIds, Options>>;

const CHOICE_HELPERS: ReadonlySet<string> = new Set([
  'plural',
  'ordinal',
  'select',
] satisfies GTMessageHelperName[]);
const PART_HELPER = 'part' satisfies GTMessageHelperName;

/** Whether a specifier imports only a type, which can't run as a tag. */
function isTypeOnly(specifier: TSESTree.ImportSpecifier): boolean {
  return (
    specifier.importKind === 'type' ||
    (specifier.parent as TSESTree.ImportDeclaration).importKind === 'type'
  );
}

/** The value specifier an identifier is imported through from a GT message entry. */
function getHelperImport(
  context: Context,
  node: TSESTree.Node
): TSESTree.ImportSpecifier | undefined {
  if (node.type !== AST_NODE_TYPES.Identifier) return undefined;
  const variable = ASTUtils.findVariable(
    context.sourceCode.getScope(node),
    node
  );
  const def = variable?.defs[0];
  if (
    def?.type !== 'ImportBinding' ||
    def.node.type !== AST_NODE_TYPES.ImportSpecifier ||
    def.parent.type !== AST_NODE_TYPES.ImportDeclaration ||
    !isGTMessageImportSource(def.parent.source.value) ||
    isTypeOnly(def.node)
  ) {
    return undefined;
  }
  return def.node;
}

function getImportedName(specifier: TSESTree.ImportSpecifier): string {
  return specifier.imported.type === AST_NODE_TYPES.Identifier
    ? specifier.imported.name
    : specifier.imported.value;
}

function isHelper(
  context: Context,
  node: TSESTree.Node,
  name: GTMessageHelperName
) {
  const specifier = getHelperImport(context, node);
  return specifier !== undefined && getImportedName(specifier) === name;
}

/** Strips `as`, `satisfies`, `!`, and `<T>`, which don't run. */
function unwrap(node: TSESTree.Node): TSESTree.Node {
  while (
    node.type === AST_NODE_TYPES.TSAsExpression ||
    node.type === AST_NODE_TYPES.TSSatisfiesExpression ||
    node.type === AST_NODE_TYPES.TSNonNullExpression ||
    node.type === AST_NODE_TYPES.TSTypeAssertion
  ) {
    node = node.expression;
  }
  return node;
}

function isPart(context: Context, node: TSESTree.Node): boolean {
  return (
    node.type === AST_NODE_TYPES.TaggedTemplateExpression &&
    isHelper(context, node.tag, PART_HELPER)
  );
}

/** The CLI reads a branch inline, or a part`...` behind a same-file const. */
function isExtractableBranch(context: Context, node: TSESTree.Node): boolean {
  if (node.type === AST_NODE_TYPES.Literal)
    return typeof node.value === 'string';
  if (node.type === AST_NODE_TYPES.TemplateLiteral) {
    return node.expressions.length === 0;
  }
  if (isPart(context, node)) return true;
  if (node.type !== AST_NODE_TYPES.Identifier) return false;
  const variable = ASTUtils.findVariable(
    context.sourceCode.getScope(node),
    node
  );
  const def = variable?.defs[0];
  return (
    def?.type === 'Variable' &&
    def.parent.kind === 'const' &&
    def.node.id.type === AST_NODE_TYPES.Identifier &&
    def.node.init != null &&
    isPart(context, def.node.init)
  );
}

type PartBinding = { name: string; importAfter?: TSESTree.ImportSpecifier };

/**
 * The local name for part at `node`: an existing value import, or
 * `part` added to the helper's import. Undefined when `part` means something
 * else there, including a type-only import, so no fix is offered.
 */
function getPartBinding(
  context: Context,
  node: TSESTree.Node,
  helperImport: TSESTree.ImportSpecifier
): PartBinding | undefined {
  const scope = context.sourceCode.getScope(node);
  for (const statement of context.sourceCode.ast.body) {
    if (
      statement.type !== AST_NODE_TYPES.ImportDeclaration ||
      !isGTMessageImportSource(statement.source.value)
    ) {
      continue;
    }
    for (const specifier of statement.specifiers) {
      if (
        specifier.type === AST_NODE_TYPES.ImportSpecifier &&
        getImportedName(specifier) === PART_HELPER &&
        !isTypeOnly(specifier) &&
        ASTUtils.findVariable(scope, specifier.local.name)?.defs[0]?.node ===
          specifier
      ) {
        return { name: specifier.local.name };
      }
    }
  }
  if (
    ASTUtils.findVariable(scope, PART_HELPER) ||
    context.sourceCode.scopeManager?.globalScope?.through.some(
      (ref) => ref.identifier.name === PART_HELPER
    )
  ) {
    return undefined;
  }
  // Append after the last named import, as import-utils does.
  const declaration = helperImport.parent as TSESTree.ImportDeclaration;
  const named = declaration.specifiers.filter(
    (specifier) => specifier.type === AST_NODE_TYPES.ImportSpecifier
  );
  const lastNamed = named[named.length - 1];
  if (!lastNamed) return undefined;
  return { name: PART_HELPER, importAfter: lastNamed };
}

function wrapInPart(
  binding: PartBinding,
  branches: TSESTree.TemplateLiteral[]
) {
  return (fixer: RuleFixer) => {
    const fixes = branches.map((branch) =>
      fixer.insertTextBefore(branch, binding.name)
    );
    if (binding.importAfter) {
      fixes.unshift(
        fixer.insertTextAfter(binding.importAfter, `, ${binding.name}`)
      );
    }
    return fixes;
  };
}

export const staticBranch = createRule<Options, MessageIds>({
  name: 'static-branch',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require plural, ordinal, and select branches to be static text or part`...`.',
    },
    hasSuggestions: true,
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: {
          autoInsertPart: {
            type: 'boolean',
            description:
              'Insert part in plural and ordinal branches that interpolate only the imported n.',
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      needsPart:
        'This branch has values, and a plain template literal turns them into text, so the message never matches a translation. Write it as part`...` (e.g. other: part`${n} items`).',
      notStatic:
        'Write this branch inline as a string or part`...`, or as a const holding part`...`, so the CLI can extract the message.',
      wrapInPart: 'Wrap the branch in part`...`.',
    },
  },
  defaultOptions: [{ autoInsertPart: false }],
  create(context, [{ autoInsertPart }]) {
    const needsImport: TSESTree.TemplateLiteral[] = [];
    let newBinding: PartBinding | undefined;
    return {
      CallExpression(node) {
        const helperImport = getHelperImport(context, node.callee);
        if (!helperImport) return;
        const helper = getImportedName(helperImport);
        if (!CHOICE_HELPERS.has(helper)) return;
        const branches = node.arguments[1];
        if (branches?.type !== AST_NODE_TYPES.ObjectExpression) return;
        for (const property of branches.properties) {
          if (property.type !== AST_NODE_TYPES.Property) continue;
          // `__proto__:` sets the prototype and adds no branch; a getter or
          // method by that name is an own property.
          if (
            property.kind === 'init' &&
            !property.method &&
            !property.computed &&
            !property.shorthand &&
            ((property.key.type === AST_NODE_TYPES.Identifier &&
              property.key.name === '__proto__') ||
              (property.key.type === AST_NODE_TYPES.Literal &&
                property.key.value === '__proto__'))
          ) {
            continue;
          }
          const value = unwrap(property.value);
          if (isExtractableBranch(context, value)) continue;
          if (value.type !== AST_NODE_TYPES.TemplateLiteral) {
            context.report({ node: property.value, messageId: 'notStatic' });
            continue;
          }
          // A tagged template cannot take a const assertion.
          if (value !== property.value) {
            context.report({ node: value, messageId: 'needsPart' });
            continue;
          }
          const binding = getPartBinding(context, value, helperImport);
          if (!binding) {
            context.report({ node: value, messageId: 'needsPart' });
            continue;
          }
          // Only n is known to throw on string coercion; other values may change meaning under part.
          const autoFix =
            autoInsertPart &&
            helper !== 'select' &&
            value.expressions.every((expression) =>
              isHelper(context, expression, 'n')
            );
          if (autoFix && binding.importAfter) {
            newBinding ??= binding;
            needsImport.push(value);
            continue;
          }
          const fix = wrapInPart(binding, [value]);
          context.report({
            node: value,
            messageId: 'needsPart',
            fix: autoFix ? fix : null,
            suggest: autoFix ? null : [{ messageId: 'wrapInPart', fix }],
          });
        }
      },
      'Program:exit'() {
        if (!newBinding) return;
        // Single-pass linters leave separate diagnostics open even when a shared fix edits every branch.
        context.report({
          node: needsImport[0]!, // The first branch sets newBinding.
          messageId: 'needsPart',
          fix: wrapInPart(newBinding, needsImport),
        });
      },
    };
  },
});

import { ESLintUtils, TSESTree } from '@typescript-eslint/utils';
import type { RuleFixer } from '@typescript-eslint/utils/ts-eslint';
import {
  ALLOWED_BRANCH_ATTRIBUTE_JSX_EXPRESSIONS,
  ALLOWED_JSX_EXPRESSIONS,
  SELECT_COMPONENT_NAME,
  GT_LIBRARIES,
  RULE_URL,
  VAR_COMPONENT_NAME,
} from '../../utils/constants.js';
import {
  isBranchComponent,
  isBranchingComponent,
  isDeriveComponent,
  isTComponent,
  isVariableComponent,
} from '../../utils/isGTFunction.js';
import { isContentBranch } from '../../utils/branching-utils.js';
import {
  getGTImportDecls,
  addComponentImport,
} from '../../utils/import-utils.js';
import {
  isBranchableConditional,
  isBranchableLogicalAnd,
} from '../../utils/expression-utils.js';
import { generateBranch, generateLogicalAnd } from './branch-fix.js';
import { ScopeStack } from './ScopeStack.js';

function isEmptyExpression(node: TSESTree.JSXExpressionContainer): boolean {
  return node.expression.type === TSESTree.AST_NODE_TYPES.JSXEmptyExpression;
}

/**
 * Static JSX applies to children of the <T> component
 */
const createRule = ESLintUtils.RuleCreator((name) => `${RULE_URL}${name}`);

export const staticJsx = createRule({
  name: 'static-jsx',
  meta: {
    type: 'problem',
    docs: {
      description: 'The <T> component must only have static children.',
    },
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: {
          libs: {
            type: 'array',
            items: {
              type: 'string',
            },
            description:
              'List of library modules to check for translation components',
          },
        },
        additionalProperties: false,
      },
    ],
    hasSuggestions: false,
    messages: {
      dynamicContent:
        'All dynamic content must be wrapped in a variable component (<Var>, <DateTime>, <Num>, or <Currency>).',
    },
  },
  defaultOptions: [{ libs: GT_LIBRARIES }],
  create(context, [options]) {
    const { libs = GT_LIBRARIES } = options;

    function createWrapperFix(
      fixer: RuleFixer,
      node: TSESTree.JSXExpressionContainer
    ) {
      const fixes: ReturnType<RuleFixer['replaceText']>[] = [];
      const gtImportDecls = getGTImportDecls(context.sourceCode, libs);
      const expr = node.expression as TSESTree.Expression;
      // A name the file binds where the fix is written, to a UI component for one.
      const isBound = (name: string) => {
        for (
          let scope: ReturnType<typeof context.sourceCode.getScope> | null =
            context.sourceCode.getScope(node);
          scope;
          scope = scope.upper
        ) {
          if (scope.set.has(name)) return true;
        }
        return false;
      };
      // JSX as an attribute value keeps its braces: gt reads only a string or
      // an expression there.
      const replace = (jsx: string) =>
        fixer.replaceText(
          node,
          node.parent.type === TSESTree.AST_NODE_TYPES.JSXAttribute
            ? `{${jsx}}`
            : jsx
        );

      if (isBranchableConditional(expr)) {
        // { cond ? "yes" : "no" }
        // Import Select Component
        const branchTag = addComponentImport(
          gtImportDecls,
          SELECT_COMPONENT_NAME,
          fixes,
          fixer,
          isBound
        );
        fixes.push(
          replace(generateBranch(expr, branchTag, context.sourceCode))
        );
        return fixes;
      }

      if (isBranchableLogicalAnd(expr)) {
        // { x && "Active" }
        // Import Select Component
        const branchTag = addComponentImport(
          gtImportDecls,
          SELECT_COMPONENT_NAME,
          fixes,
          fixer,
          isBound
        );
        fixes.push(
          replace(generateLogicalAnd(expr, branchTag, context.sourceCode))
        );
        return fixes;
      }

      // { Math.random() }
      // Import Var Component
      const varTag = addComponentImport(
        gtImportDecls,
        VAR_COMPONENT_NAME,
        fixes,
        fixer,
        isBound
      );
      const sourceCode = context.sourceCode.getText(node);
      fixes.push(replace(`<${varTag}>${sourceCode}</${varTag}>`));
      return fixes;
    }

    // Track the T component stack
    const scopeStack = new ScopeStack();
    return {
      /**
       * Flag dynamic content
       * When we are inside of a branching attribute, mark it as Select-T
       */
      JSXExpressionContainer(node: TSESTree.JSXExpressionContainer) {
        if (isEmptyExpression(node)) return;
        // Handle T component and branching attribute cases
        if (scopeStack.inTranslatableContent()) {
          if (!ALLOWED_JSX_EXPRESSIONS.includes(node.expression.type)) {
            return context.report({
              node,
              messageId: 'dynamicContent',
              fix(fixer) {
                return createWrapperFix(fixer, node);
              },
            });
          }
        } else if (scopeStack.inBranchingAttribute()) {
          // Translate as normal
          scopeStack.push('T');
          // Check errors
          if (
            !ALLOWED_BRANCH_ATTRIBUTE_JSX_EXPRESSIONS.includes(
              node.expression.type
            )
          ) {
            return context.report({
              node,
              messageId: 'dynamicContent',
              fix(fixer) {
                return createWrapperFix(fixer, node);
              },
            });
          }
        }
      },
      'JSXExpressionContainer:exit'(node) {
        if (isEmptyExpression(node) || !scopeStack.inBranchT()) return;
        scopeStack.pop();
      },
      /**
       * Flag the entrance/exit of a T component
       */
      JSXElement(node) {
        // Filter out non-T components
        if (isTComponent({ context, node: node.openingElement, libs }))
          scopeStack.push('T');
        else if (
          isVariableComponent({ context, node: node.openingElement, libs })
        )
          scopeStack.push('no-T');
        else if (
          isDeriveComponent({ context, node: node.openingElement, libs })
        )
          scopeStack.push('no-T');
      },
      'JSXElement:exit'(node) {
        if (
          isTComponent({ context, node: node.openingElement, libs }) ||
          isVariableComponent({ context, node: node.openingElement, libs }) ||
          isDeriveComponent({ context, node: node.openingElement, libs })
        ) {
          scopeStack.pop();
        }
      },
      /**
       * JSXOpeningElement, JSXOpeningElement:exit handle ignoring arguments
       */
      JSXOpeningElement(node) {
        if (
          scopeStack.inTranslatableContent() &&
          isBranchingComponent({ context, node, libs })
        ) {
          if (isBranchComponent({ context, node, libs })) {
            scopeStack.push('Select');
          } else {
            scopeStack.push('Plural');
          }
        } else {
          scopeStack.push('no-T');
        }
      },
      'JSXOpeningElement:exit'() {
        scopeStack.pop();
      },
      /**
       * JSXAttribute for branch/plural children
       * TODO: disallow spreads, (unless we know that they somehow only contain "value" or "n" properties)
       */
      JSXAttribute(node: TSESTree.JSXAttribute) {
        // Filter out non-branching attributes, or non-expression containers
        if (
          !scopeStack.inBranchingComponent() ||
          node.value?.type !== TSESTree.AST_NODE_TYPES.JSXExpressionContainer
        ) {
          return;
        }

        // Filter out branching properties, or non-options (null, literals, etc.)
        if (!isContentBranch({ tScope: scopeStack.getScope(), node })) return;
        scopeStack.push('Branching-Attribute');
      },
      'JSXAttribute:exit'(node: TSESTree.JSXAttribute) {
        if (
          !scopeStack.inBranchingAttribute() ||
          node.value?.type !== TSESTree.AST_NODE_TYPES.JSXExpressionContainer
        ) {
          return;
        }

        // Filter out branching properties, or non-options (null, literals, etc.)
        if (!isContentBranch({ tScope: scopeStack.getScope(), node })) return;
        scopeStack.pop();
      },
    };
  },
});

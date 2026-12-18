import * as t from '@babel/types';
import { parse } from '@generaltranslation/icu/parser';

const MEANINGFUL_REGEX = /[\p{L}\p{N}]/u;

/**
 * Checks if a node is meaningful. Does not recurse into children.
 * @param node - The node to check
 * @returns Whether the node is meaningful
 */
export function isMeaningful(node: t.Node): boolean {
  if (t.isStringLiteral(node) || t.isJSXText(node)) {
    return MEANINGFUL_REGEX.test(node.value);
  }
  // Handle template literals without expressions
  if (t.isTemplateLiteral(node) && node.expressions.length === 0) {
    const quasi = node.quasis[0];
    if (quasi) return MEANINGFUL_REGEX.test(quasi.value.raw);
  }
  if (t.isJSXExpressionContainer(node)) {
    const value = isStaticExpression(node.expression);
    if (value.isStatic && value.value) {
      return MEANINGFUL_REGEX.test(value.value);
    }
  }
  if (t.isBinaryExpression(node)) {
    if (node.operator === '+') {
      return isMeaningful(node.left) || isMeaningful(node.right);
    }
  }
  return false;
}

export function isStaticExpression(
  expr: t.Expression | t.JSXEmptyExpression,
  jsxStatic?: false
): {
  isStatic: boolean;
  value?: string;
};
export function isStaticExpression(
  expr: t.Expression | t.JSXEmptyExpression,
  jsxStatic?: true
): {
  isStatic: boolean;
  value?: string | boolean | null;
};
export function isStaticExpression(
  expr: t.Expression | t.JSXEmptyExpression,
  jsxStatic?: boolean
): {
  isStatic: boolean;
  value?: string | boolean | null;
};
/**
 * Checks if an expression is a static expression (does not contain any variables which could change at runtime).
 * @param expr - The expression to check
 * @param jsxStatic - Whether to return JSX-compatible values (boolean, null) in addition to strings
 * @returns An object containing the result of the static check
 */
export function isStaticExpression(
  expr: t.Expression | t.JSXEmptyExpression,
  jsxStatic = false
): {
  isStatic: boolean;
  value?: string | boolean | null;
} {
  // Handle empty expressions
  if (t.isJSXEmptyExpression(expr)) {
    return { isStatic: true, value: '' };
  }

  // Handle direct string literals
  if (t.isStringLiteral(expr)) {
    return { isStatic: true, value: expr.value };
  }

  // Handle template literals without expressions
  if (t.isTemplateLiteral(expr) && expr.expressions.length === 0) {
    const quasi = expr.quasis[0];
    if (quasi) {
      return {
        isStatic: true,
        value: jsxStatic ? quasi.value.cooked : quasi.value.raw,
      };
    }
  }

  // Binary expressions are not derivable
  if (t.isBinaryExpression(expr)) {
    // Not a derivable expression
    return { isStatic: false };
  }

  // Handle parenthesized expressions
  if (t.isParenthesizedExpression(expr)) {
    return isStaticExpression(expr.expression, jsxStatic);
  }

  // What TypeScript compiles away: 'Hello' as const is the string
  if (
    t.isTSAsExpression(expr) ||
    t.isTSSatisfiesExpression(expr) ||
    t.isTSNonNullExpression(expr) ||
    t.isTSTypeAssertion(expr)
  ) {
    return isStaticExpression(expr.expression, jsxStatic);
  }

  // Handle numeric literals by converting them to strings
  if (t.isNumericLiteral(expr)) {
    return { isStatic: true, value: String(expr.value) };
  }

  // Handle unary expressions by converting them to strings
  if (t.isUnaryExpression(expr)) {
    let value: string;
    let operator = '';
    if (expr.operator === '-') {
      operator = expr.operator;
    }
    if (t.isNumericLiteral(expr.argument)) {
      if (expr.argument.value === 0) {
        value = '0';
      } else {
        value = operator + expr.argument.value.toString();
      }
    } else {
      // invalid
      return { isStatic: false };
    }

    return { isStatic: true, value };
  }

  // Handle boolean literals by converting them to strings
  if (t.isBooleanLiteral(expr)) {
    return {
      isStatic: true,
      value: jsxStatic ? expr.value : String(expr.value),
    };
  }

  // Handle null literal
  if (t.isNullLiteral(expr)) {
    return { isStatic: true, value: jsxStatic ? null : 'null' };
  }

  // Not a derivable expression
  return { isStatic: false };
}

/**
 * Checks if an expression is a static value (a string, number, or template literal).
 * @param expr - The expression to check
 * @returns Whether the expression is a static value
 */
export function isStaticValue(
  expr: t.Expression | t.JSXEmptyExpression
): boolean {
  if (t.isStringLiteral(expr)) {
    return true;
  }
  if (t.isNumericLiteral(expr)) {
    return true;
  }
  if (t.isTemplateLiteral(expr)) {
    return true;
  }
  return false;
}

/**
 * Checks if a string is a valid ICU message format.
 * @param string - The string to check
 * @returns Whether the string is a valid ICU message format
 */
export function isValidIcu(string: string): {
  isValid: boolean;
  error?: string;
} {
  try {
    parse(string);
  } catch (error) {
    return {
      isValid: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  return { isValid: true };
}

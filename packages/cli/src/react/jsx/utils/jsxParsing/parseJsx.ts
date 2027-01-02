import type { Metadata } from '../../../../types/index.js';
import type { Updates } from 'generaltranslation';
import { randomUUID } from 'node:crypto';
import generateModule from '@babel/generator';
// Handle CommonJS/ESM interop
const generate = generateModule.default || generateModule;

import * as t from '@babel/types';
import { parse } from '@babel/parser';
import { addGTIdentifierToSyntaxTree } from './addGTIdentifierToSyntaxTree.js';
import {
  warnHasUnwrappedExpressionSync,
  warnNestedTComponent,
  warnFunctionNotFoundSync,
  warnMissingReturnSync,
  warnDuplicateFunctionDefinitionSync,
  warnInvalidDeriveInitSync,
  warnRecursiveFunctionCallSync,
  warnDataAttrOnBranch,
  warnBranchOtherPropSync,
  warnInvalidExactPluralPropSync,
  warnUnknownPluralPropSync,
  warnRemovedBranchComponentSync,
  warnSpreadAttributeSync,
  warnNestedInternalTComponent,
  warnDeriveNonConstVariableSync,
  warnDeriveDestructuringSync,
} from '../../../../console/index.js';
import { isAcceptedPluralForm } from 'generaltranslation/internal';
import { isStaticExpression } from '../../evaluateJsx.js';
import {
  BRANCH_COMPONENT,
  SELECT_COMPONENT,
  DATA_ATTR_PREFIX,
  DERIVE_COMPONENT,
  ORDINAL_COMPONENT,
  PLURAL_COMPONENT,
  PLURAL_CONTROL_PROPS,
  TRANSLATION_COMPONENT,
  INTERNAL_TRANSLATION_COMPONENT,
  VARIABLE_TYPES,
} from '../constants.js';
import {
  HTML_CONTENT_PROPS,
  type JsxChildren,
} from '@generaltranslation/format';
import { NodePath } from '@babel/traverse';
import { findBindingFunction } from '../stringParsing/extractMessageTrees/followHelpers.js';
import { resolveImportPath } from '../resolveImportPath.js';
import { resolveJsxTag } from './resolveJsxTag.js';

import traverseModule from '@babel/traverse';
import { buildImportMap } from '../buildImportMap.js';
import { getPathsAndAliases } from '../getPathsAndAliases.js';
import { parseTProps } from './parseTProps.js';
import { handleChildrenWhitespace } from './handleChildrenWhitespace.js';
import { MultiplicationNode, JsxTree, isElementNode } from './types.js';
import { multiplyJsxTree } from './multiplication/multiplyJsxTree.js';
import { removeNullChildrenFields } from './removeNullChildrenFields.js';
import {
  ensureTAndVarImported,
  autoInsertJsxComponents,
} from './autoInsertion.js';
import { GTLibrary } from '../../../../types/libraries.js';
import { getSourceParserPlugins } from '../sourceParserPlugins.js';
import path from 'node:path';
import {
  extractSourceCode,
  resetSourceCodeCache,
} from '../extractSourceCode.js';
import { SURROUNDING_LINE_COUNT } from '../../../../utils/constants.js';
import {
  handleDerivation,
  resetDerivationCaches,
} from '../stringParsing/derivation/handleDerivation.js';
import {
  type DerivationOptions,
  visitReturns,
  parseStringExpression,
  nodeToStrings,
  resetStringCaches,
} from '../parseString.js';
import type { StringNode } from '../types.js';
import { readSourceFile } from '../crossFileReads.js';
import {
  memoizedRead,
  noteGuardHit,
  type MemoizedRead,
} from '../memoizedReads.js';

// Handle CommonJS/ESM interop
const traverse = traverseModule.default || traverseModule;

// For tracking Derive
type DerivableTracker = {
  isDerivable: boolean;
};

/**
 * Props object for JSX elements and fragments.
 */
type JSXProps = {
  children?: JsxTree | MultiplicationNode | (JsxTree | MultiplicationNode)[];
  [key: string]:
    | string
    | number
    | boolean
    | JsxTree
    | MultiplicationNode
    | (JsxTree | MultiplicationNode)[]
    | null
    | undefined;
};

/**
 * Immutable configuration options for parsing.
 */
type ConfigOptions = {
  parsingOptions: DerivationOptions;
  importAliases: Record<string, string>;
  pkgs: GTLibrary[];
  file: string;
  includeSourceCodeContext?: boolean;
  enableAutoJsxInjection?: boolean;
  autoderive?: boolean;
};

/**
 * Mutable state for tracking parsing progress.
 */
type StateTracker = {
  visited: Set<string> | null;
  callStack: string[];
  derivableTracker: DerivableTracker;
  importedFunctionsMap: Map<string, string>;
};

/**
 * Collectors for errors, warnings, and unwrapped expressions.
 */
type OutputCollector = {
  onComponent?: (
    path: NodePath<t.JSXElement>,
    updates: Updates,
    complete: boolean
  ) => void;
  errors: string[];
  warnings: Set<string>;
  unwrappedExpressions: string[];
  /** Receives each file a function could not be read from: what it returns is missing from the updates. */
  skippedFiles: string[];
};

// TODO: currently we cover VariableDeclaration and FunctionDeclaration nodes, but are there others we should cover as well?

/**
 * Cache for resolved import paths to avoid redundant I/O operations.
 * Key: `${currentFile}::${importPath}`
 * Value: resolved absolute path or null
 */
const resolveImportPathCache = new Map<string, string | null>();

/**
 * Cache for processed functions to avoid re-parsing the same files.
 * Key: `${filePath}::${functionName}::${argIndex}`
 * Value: boolean indicating whether the function was found and processed
 */
const processFunctionCache = new Map<
  string,
  MemoizedRead<MultiplicationNode | null>
>();

/** Forgets what an earlier scan in this process read from other files: a file may have changed or moved, and a scan reports each file it could not read itself. */
export function resetScanCaches(): void {
  resolveImportPathCache.clear();
  processFunctionCache.clear();
  resetDerivationCaches();
  resetStringCaches();
  resetSourceCodeCache();
}

/**
 * Entry point for JSX parsing
 */
export function parseTranslationComponent({
  originalName,
  localName,
  path,
  updates,
  config,
  output,
}: {
  originalName: string;
  localName: string;
  path: traverseModule.NodePath<traverseModule.Node>;
  updates: Updates;
  config: ConfigOptions;
  output: OutputCollector;
}) {
  // First, collect all imports in this file to track cross-file function calls
  const importedFunctionsMap: Map<string, string> = buildImportMap(
    path.scope.getProgramParent().path
  );
  const binding = path.scope.getBinding(localName);
  if (!binding) return;
  for (const refPath of binding.referencePaths) {
    const name = refPath.parentPath?.isJSXMemberExpression()
      ? refPath.parentPath
      : refPath;
    const opening = name.parentPath;
    if (!opening?.isJSXOpeningElement() || opening.node.name !== name.node)
      continue;
    const jsxElementPath = opening.parentPath;
    if (
      !jsxElementPath.isJSXElement() ||
      resolveJsxTag(jsxElementPath, opening.node.name, config.importAliases) !==
        originalName
    )
      continue;

    // Parse <T> component
    const start = updates.length;
    const complete = parseJSXElement({
      scopeNode: jsxElementPath,
      node: jsxElementPath.node,
      updates,
      config,
      state: {
        visited: null,
        callStack: [],
        derivableTracker: { isDerivable: false },
        importedFunctionsMap,
      },
      output,
    });
    output.onComponent?.(jsxElementPath, updates.slice(start), complete);
  }
}

function unwrapExpression(
  expression: t.Expression | t.JSXEmptyExpression
): t.Expression | t.JSXEmptyExpression {
  if (
    t.isTSAsExpression(expression) ||
    t.isTSSatisfiesExpression(expression) ||
    t.isTSNonNullExpression(expression) ||
    t.isTSTypeAssertion(expression) ||
    t.isParenthesizedExpression(expression)
  )
    return unwrapExpression(expression.expression);
  return expression;
}

function isStaticStringExpression(node: t.Expression | t.JSXEmptyExpression) {
  const expression = unwrapExpression(node);
  return (
    t.isStringLiteral(expression) ||
    (t.isTemplateLiteral(expression) && expression.expressions.length === 0)
  );
}

// React treats a lone numeric zero differently from the string "0" inside an element.
function numericChild(
  node: t.Expression | t.JSXEmptyExpression,
  output: OutputCollector
) {
  const value = unwrapExpression(node);
  if (t.isNumericLiteral(value)) return value.value;
  if (!t.isUnaryExpression(value)) return;
  const argument = unwrapExpression(value.argument);
  if (t.isNumericLiteral(argument)) {
    if (value.operator === '-') return -argument.value;
    if (value.operator === '+') return argument.value;
  }
  output.unwrappedExpressions.push(generate(value).code);
  return null;
}

/**
 * Builds a JSX tree from a given node, recursively handling children.
 * @param node - The node to build the tree from
 * @param helperPath - NodePath for AST traversal
 * @param scopeNode - Scope node for binding resolution
 * @param insideT - Whether the current node is inside a <T> component
 * @param inDerive - Whether we're inside a <Derive> component
 * @param config - Immutable configuration options
 * @param state - Mutable state tracking
 * @param output - Error/warning collectors
 * @returns The built JSX tree
 */
function buildJSXTree({
  node,
  helperPath,
  scopeNode,
  insideT,
  inDerive,
  config,
  state,
  output,
}: {
  node: t.Node | null | undefined;
  helperPath: NodePath;
  scopeNode: NodePath;
  insideT: boolean;
  inDerive: boolean;
  config: ConfigOptions;
  state: StateTracker;
  output: OutputCollector;
}): JsxTree | MultiplicationNode | (JsxTree | MultiplicationNode)[] {
  if (t.isJSXExpressionContainer(node)) {
    // Skip JSX comments
    if (t.isJSXEmptyExpression(node.expression)) {
      return null;
    }

    if (inDerive) {
      return processDeriveExpression({
        config,
        state,
        output,
        expressionNodePath: helperPath.get(
          'expression'
        ) as NodePath<t.Expression>,
        scopeNode,
      });
    }

    const expr = node.expression;
    if (t.isJSXElement(expr) || t.isJSXFragment(expr)) {
      return buildJSXTree({
        node: expr,
        insideT,
        inDerive: inDerive,
        scopeNode,
        helperPath: helperPath.get('expression'),
        config,
        state,
        output,
      });
    }

    if (config.parsingOptions.manifestHelpers) {
      const numeric = numericChild(expr, output);
      if (numeric !== undefined) return numeric;
    }
    const staticAnalysis = isStaticExpression(expr, true);
    if (staticAnalysis.isStatic && staticAnalysis.value !== undefined) {
      // Preserve the exact whitespace for static string expressions
      return {
        nodeType: 'expression',
        result: staticAnalysis.value,
      };
    }

    // Keep existing behavior for non-static expressions
    const code = generate(node).code;
    output.unwrappedExpressions.push(code); // Keep track of unwrapped expressions for error reporting
    return code;
  } else if (t.isJSXText(node)) {
    // Updated JSX Text handling
    // JSX Text handling following React's rules
    const text = node.value;
    return text;
  } else if (t.isJSXElement(node)) {
    const element = node;
    const elementName = element.openingElement.name;

    let typeName;
    if (t.isJSXIdentifier(elementName)) {
      typeName = elementName.name;
    } else if (t.isJSXMemberExpression(elementName)) {
      typeName = generate(elementName).code;
    } else {
      typeName = null;
    }

    const componentType = resolveJsxTag(
      helperPath,
      elementName,
      config.importAliases
    );

    // When enableAutoJsxInjection is on and we're inside a Derive context,
    // any auto-inserted T component will be stripped at runtime by
    // removeInjectedT. Unwrap it transparently — process the T's children
    // as if the T wasn't there. Check this BEFORE the nested-T warning
    // so we don't emit spurious errors for expected auto-inserted nesting.
    if (
      componentType === INTERNAL_TRANSLATION_COMPONENT &&
      inDerive &&
      config.enableAutoJsxInjection
    ) {
      const childResults: (JsxTree | MultiplicationNode)[] = [];
      for (const helperChild of helperPath.get('children')) {
        const result = buildJSXTree({
          node: helperChild.node,
          helperPath: helperChild,
          scopeNode,
          insideT: true,
          inDerive: true,
          config,
          state,
          output,
        });
        if (result !== null) {
          if (Array.isArray(result)) {
            childResults.push(...result);
          } else {
            childResults.push(result);
          }
        }
      }
      if (childResults.length === 0) return null;
      const [onlyResult] = childResults;
      if (childResults.length === 1 && onlyResult !== undefined) {
        return onlyResult;
      }
      // Return array — callers flatten this into parent's children
      return childResults;
    }

    if (
      (componentType === TRANSLATION_COMPONENT ||
        componentType === INTERNAL_TRANSLATION_COMPONENT) &&
      insideT
    ) {
      // Add warning: Nested <T> components are allowed, but they are advised against
      output.warnings.add(
        warnNestedTComponent(
          config.file,
          `${element.loc?.start?.line}:${element.loc?.start?.column}`
        )
      );
      if (componentType === INTERNAL_TRANSLATION_COMPONENT) {
        output.errors.push(
          warnNestedInternalTComponent(
            config.file,
            `${element.loc?.start?.line}:${element.loc?.start?.column}`
          )
        );
      }
    }

    if (componentType === BRANCH_COMPONENT) {
      output.warnings.add(
        warnRemovedBranchComponentSync(
          config.file,
          `${element.loc?.start?.line}:${element.loc?.start?.column}`
        )
      );
    }

    const props: JSXProps = {};

    const branching =
      componentType === SELECT_COMPONENT ||
      componentType === PLURAL_COMPONENT ||
      componentType === ORDINAL_COMPONENT
        ? componentType
        : undefined;
    const elementIsSelect = branching === SELECT_COMPONENT;
    const elementIsPlural = branching !== undefined && !elementIsSelect;

    const variableType = componentType && VARIABLE_TYPES[componentType];
    const manifest = config.parsingOptions.manifestHelpers;
    let childPaths: NodePath[] = helperPath.get('children');
    const helperAttributes = helperPath.get('openingElement').get('attributes');
    helperAttributes.forEach((helperAttribute) => {
      const attr = helperAttribute.node;
      if (t.isJSXAttribute(attr)) {
        const attrName =
          typeof attr.name.name === 'string'
            ? attr.name.name
            : attr.name.name.name;
        if (manifest && variableType && attrName === 'name') {
          const value = attr.value;
          if (t.isStringLiteral(value)) props.name = value.value;
          else if (
            t.isJSXExpressionContainer(value) &&
            isStaticStringExpression(value.expression)
          ) {
            props.name = isStaticExpression(value.expression, true).value;
          } else output.unwrappedExpressions.push(generate(attr).code);
          return;
        }
        if (manifest && !variableType && attrName === 'children') {
          // React uses the children prop only when no JSX child survives whitespace and comment removal.
          if (t.react.buildChildren(element).length) return;
          if (attr.value)
            childPaths = [helperAttribute.get('value') as NodePath];
          else output.unwrappedExpressions.push(generate(attr).code);
          return;
        }
        let attrValue = null;
        if (elementIsSelect && attrName.startsWith(DATA_ATTR_PREFIX)) {
          const location = `${attr.loc?.start?.line}:${attr.loc?.start?.column}`;
          output.errors.push(
            warnDataAttrOnBranch(config.file, attrName, location)
          );
        }
        if ((elementIsPlural || elementIsSelect) && attrName === 'other') {
          output.errors.push(
            warnBranchOtherPropSync(
              config.file,
              branching,
              `${attr.loc?.start?.line}:${attr.loc?.start?.column}`
            )
          );
        }
        if (
          elementIsPlural &&
          attrName !== 'other' &&
          attrName !== 'children' &&
          attrName !== 'key' &&
          !attrName.startsWith(DATA_ATTR_PREFIX) &&
          !PLURAL_CONTROL_PROPS.has(attrName) &&
          !isAcceptedPluralForm(attrName)
        ) {
          // `_01` looks like an exact number but is not a branch.
          const warnIgnoredProp = /^_\d/.test(attrName)
            ? warnInvalidExactPluralPropSync
            : warnUnknownPluralPropSync;
          output.warnings.add(
            warnIgnoredProp(
              config.file,
              branching,
              attrName,
              `${attr.loc?.start?.line}:${attr.loc?.start?.column}`
            )
          );
        }
        if (attr.value) {
          if (t.isStringLiteral(attr.value)) {
            attrValue = attr.value.value;
          } else if (t.isJSXExpressionContainer(attr.value)) {
            const helperValue = helperAttribute.get(
              'value'
            ) as NodePath<t.JSXExpressionContainer>;
            // Check if this is an HTML content prop (title, placeholder, alt, etc.)
            const isHtmlContentProp = (
              Object.values(HTML_CONTENT_PROPS) as string[]
            ).includes(attrName);

            // If its a plural or branch prop
            if (
              (elementIsPlural && isAcceptedPluralForm(attrName as string)) ||
              (elementIsSelect &&
                attrName !== 'value' &&
                attrName !== 'other' &&
                !attrName.startsWith(DATA_ATTR_PREFIX))
            ) {
              // Make sure that variable strings like {`I have ${count} book`} are invalid!
              if (
                t.isTemplateLiteral(attr.value.expression) &&
                !isStaticExpression(attr.value.expression, true).isStatic
              ) {
                output.unwrappedExpressions.push(generate(attr.value).code);
              }
              // If it's an array, flag as an unwrapped expression
              if (t.isArrayExpression(attr.value.expression)) {
                output.unwrappedExpressions.push(
                  generate(attr.value.expression).code
                );
              }
              attrValue = buildJSXTree({
                node: attr.value,
                insideT: true,
                inDerive: inDerive,
                scopeNode,
                helperPath: helperValue,
                config,
                state,
                output,
              });
            }
            // For HTML content props and children, only accept static string expressions
            else if (isHtmlContentProp || attrName === 'children') {
              const staticAnalysis = isStaticExpression(
                attr.value.expression,
                true
              );
              if (
                staticAnalysis.isStatic &&
                staticAnalysis.value !== undefined
              ) {
                attrValue =
                  attrName === 'children'
                    ? {
                        nodeType: 'expression' as const,
                        result: staticAnalysis.value,
                      }
                    : isStaticStringExpression(attr.value.expression)
                      ? staticAnalysis.value
                      : null;
              } else if (
                manifest &&
                insideT &&
                isHtmlContentProp &&
                !variableType
              ) {
                output.unwrappedExpressions.push(generate(attr).code);
              }
            }
          }
        }
        props[attrName] = attrValue;
      } else if (elementIsPlural || elementIsSelect) {
        output.errors.push(
          warnSpreadAttributeSync(
            config.file,
            branching,
            `${attr.loc?.start?.line}:${attr.loc?.start?.column}`
          )
        );
      } else if (manifest && insideT) {
        output.unwrappedExpressions.push(generate(attr).code);
      }
    });

    if (componentType === DERIVE_COMPONENT) {
      const results = {
        nodeType: 'element' as const,
        type: componentType,
        props,
      };
      // Create children array if necessary
      const childrenArray: (JsxTree | MultiplicationNode)[] = [];
      if (state.visited === null) {
        state.visited = new Set();
      }
      for (const helperChild of childPaths) {
        const result = buildJSXTree({
          node: helperChild.node,
          insideT: true,
          inDerive: true,
          scopeNode,
          helperPath: helperChild,
          config,
          state,
          output,
        });
        // Flatten array results from _T transparency unwrap inside Derive
        if (Array.isArray(result)) {
          childrenArray.push(...result);
        } else {
          childrenArray.push(result);
        }
      }
      if (childrenArray.length) {
        results.props.children = childrenArray;
      }
      return results;
    }

    if (componentType && variableType)
      return {
        nodeType: 'element',
        type: componentType,
        variableType,
        props,
      };

    const children: (JsxTree | MultiplicationNode)[] = childPaths
      .flatMap((helperChild) => {
        const result = buildJSXTree({
          node: helperChild.node,
          insideT: true,
          inDerive: inDerive,
          scopeNode,
          helperPath: helperChild,
          config,
          state,
          output,
        });
        // Flatten array results from _T transparency unwrap inside Derive
        if (Array.isArray(result)) return result;
        return [result];
      })
      .filter(
        (child): child is JsxTree | MultiplicationNode =>
          child !== null && child !== ''
      );

    const [onlyChild] = children;
    if (children.length === 1 && onlyChild !== undefined) {
      props.children = onlyChild;
    } else if (children.length > 1) {
      props.children = children;
    }

    return {
      nodeType: 'element',
      // if componentType is undefined, use typeName
      // Basically, if componentType is not a GT component, use typeName such as <div>
      type: componentType ?? typeName ?? '',
      ...(branching && { branching }),
      props,
    };
  }
  // If it's a JSX fragment
  else if (t.isJSXFragment(node)) {
    const children = helperPath
      .get('children')
      .flatMap((helperChild) => {
        const result = buildJSXTree({
          node: helperChild.node,
          insideT: true,
          inDerive: inDerive,
          scopeNode,
          helperPath: helperChild,
          config,
          state,
          output,
        });
        // Flatten array results from _T transparency unwrap inside Derive
        if (Array.isArray(result)) return result;
        return [result];
      })
      .filter(
        (child): child is JsxTree | MultiplicationNode =>
          child !== null && child !== ''
      );

    const props: JSXProps = {};

    const [onlyChild] = children;
    if (children.length === 1 && onlyChild !== undefined) {
      props.children = onlyChild;
    } else if (children.length > 1) {
      props.children = children;
    }

    return {
      nodeType: 'element',
      type: '',
      props,
    };
  }
  // If it's a string literal (standalone)
  else if (t.isStringLiteral(node)) {
    // A quoted children prop already holds its value and isn't JSX text.
    if (
      config.parsingOptions.manifestHelpers &&
      helperPath.parentPath?.isJSXAttribute()
    )
      return { nodeType: 'expression', result: node.value };
    return node.value;
  }
  // If it's a template literal
  else if (t.isTemplateLiteral(node)) {
    // We've already checked that it's derivable, and and added a warning if it's not, this check is just for fallback behavior
    const cooked = node.quasis[0]?.value.cooked;
    if (!isStaticExpression(node, true).isStatic || cooked === undefined) {
      if (config.parsingOptions.manifestHelpers)
        output.unwrappedExpressions.push(generate(node).code);
      return generate(node).code;
    }
    return cooked;
  } else if (t.isNullLiteral(node)) {
    // If it's null, return null
    return null;
  } else if (t.isBooleanLiteral(node)) {
    // If it's a boolean, return the boolean
    return node.value;
  } else if (t.isNumericLiteral(node)) {
    // If it's a number, return the number
    return node.value.toString();
  }
  // Negative
  else if (t.isUnaryExpression(node)) {
    // If it's a unary expression, return the expression
    const staticAnalysis = isStaticExpression(node, true);
    if (staticAnalysis.isStatic && staticAnalysis.value !== undefined) {
      return staticAnalysis.value;
    }
    return generate(node).code;
  } else if (
    (t.isCallExpression(node) && t.isIdentifier(node.callee)) ||
    (t.isAwaitExpression(node) &&
      t.isCallExpression(node.argument) &&
      t.isIdentifier(node.argument.callee))
  ) {
    if (inDerive) {
      const callExpression = (
        node.type === 'AwaitExpression' ? node.argument : node
      ) as t.CallExpression;
      const callee = callExpression.callee as t.Identifier;
      const calleeBinding = scopeNode.scope.getBinding(callee.name);
      if (!calleeBinding) {
        output.warnings.add(
          warnFunctionNotFoundSync(
            config.file,
            callee.name,
            `${callee.loc?.start?.line}:${callee.loc?.start?.column}`
          )
        );
        return null;
      }
      return resolveDeriveFunctionInvocationFromBinding({
        calleeBinding,
        callee,
        config,
        state,
        output,
      });
    } else {
      output.unwrappedExpressions.push(generate(node).code);
    }
  } else if (t.isParenthesizedExpression(node)) {
    const child = node.expression;
    return buildJSXTree({
      node: child,
      insideT,
      inDerive: inDerive,
      scopeNode,
      helperPath: helperPath.get('expression'),
      config,
      state,
      output,
    });
  }
  // If it's some other JS expression
  else if (
    t.isIdentifier(node) ||
    t.isMemberExpression(node) ||
    t.isCallExpression(node) ||
    t.isBinaryExpression(node) ||
    t.isLogicalExpression(node) ||
    t.isConditionalExpression(node)
  ) {
    output.unwrappedExpressions.push(generate(node).code);
  } else {
    if (node === undefined || node === null) {
      output.unwrappedExpressions.push(String(node));
    } else {
      output.unwrappedExpressions.push(generate(node).code);
    }
  }
  return null;
}
// end buildJSXTree

// Parses a JSX element and adds it to the updates array
function parseJSXElement({
  node,
  scopeNode,
  updates,
  config,
  state,
  output,
}: {
  node: t.JSXElement;
  scopeNode: NodePath<t.JSXElement>;
  updates: Updates;
  config: ConfigOptions;
  state: StateTracker;
  output: OutputCollector;
}) {
  const componentErrors: string[] = [];
  const componentWarnings: Set<string> = new Set();
  const metadata: Metadata = {};
  const relativeFilepath = path.relative(process.cwd(), config.file);
  metadata.filePaths = [relativeFilepath];

  // Extract surrounding lines from source file
  const startLine = node.loc?.start?.line;
  const endLine = node.loc?.end?.line;
  if (config.includeSourceCodeContext && startLine && endLine) {
    const entry = extractSourceCode(
      config.file,
      startLine,
      endLine,
      SURROUNDING_LINE_COUNT
    );
    if (entry && relativeFilepath) {
      metadata.sourceCode = { [relativeFilepath]: [entry] };
    }
  }

  // We'll track this flag to know if any unwrapped {variable} is found in children
  const unwrappedExpressions: string[] = [];

  // Gather <T>'s props
  parseTProps({
    openingElement: scopeNode.get('openingElement'),
    cookedContext: Boolean(output.onComponent),
    metadata,
    componentErrors,
    file: config.file,
  });

  // Resolve derive context variants if present
  let contextVariants: string[] | undefined;
  if (metadata._contextDeriveExpr) {
    const contextExpr = metadata._contextDeriveExpr as t.Expression;
    delete metadata._contextDeriveExpr;

    const contextNode = handleDerivation({
      expr: contextExpr,
      tPath: scopeNode,
      file: config.file,
      parsingOptions: config.parsingOptions,
      errors: componentErrors,
      warnings: componentWarnings,
    });
    if (contextNode) {
      contextVariants = nodeToStrings(contextNode);
    } else if (output.onComponent) {
      return false;
    }
  }

  // Flag for if contains derivable content
  const derivableTracker: DerivableTracker = {
    isDerivable: false,
  };

  // Build the JSX tree for this component
  const treeResult = buildJSXTree({
    node,
    scopeNode,
    insideT: false,
    inDerive: config.autoderive ?? false,
    helperPath: scopeNode,
    config,
    state: {
      visited: null,
      callStack: [],
      derivableTracker: derivableTracker,
      importedFunctionsMap: state.importedFunctionsMap,
    },
    output: {
      unwrappedExpressions,
      errors: componentErrors,
      warnings: componentWarnings,
      skippedFiles: output.skippedFiles,
    },
  }) as JsxTree;

  // Preserve existing catalog hashes for falsy children while the manifest tracks runtime values.
  const children = isElementNode(treeResult)
    ? treeResult.props?.children
    : undefined;
  const unwrap = output.onComponent
    ? children !== undefined
    : Boolean(children);
  const jsxTree = unwrap ? (children as JsxTree | JsxTree[]) : treeResult;

  // Update warnings
  if (componentWarnings.size > 0) {
    componentWarnings.forEach((warning) => output.warnings.add(warning));
  }

  // Update errors
  if (componentErrors.length > 0) {
    output.errors.push(...componentErrors);
    return false;
  }

  // Handle whitespace in children
  const whitespaceHandledTree = handleChildrenWhitespace(jsxTree);

  // Multiply the tree
  const multipliedTrees = multiplyJsxTree(whitespaceHandledTree);

  // Add GT identifiers to the tree
  // TODO: do this in parallel
  const minifiedTress: JsxChildren[] = [];
  for (const multipliedTree of multipliedTrees) {
    const minifiedTree = addGTIdentifierToSyntaxTree(multipliedTree);
    // Filtering null and boolean siblings must preserve React's array shape.
    const onlyChild =
      !output.onComponent &&
      Array.isArray(minifiedTree) &&
      minifiedTree.length === 1
        ? minifiedTree[0]
        : undefined;
    minifiedTress.push(onlyChild !== undefined ? onlyChild : minifiedTree);
  }

  // If we found an unwrapped expression, skip
  if (unwrappedExpressions.length > 0) {
    output.errors.push(
      warnHasUnwrappedExpressionSync(
        config.file,
        unwrappedExpressions,
        metadata.id,
        `${node.loc?.start?.line}:${node.loc?.start?.column}`
      )
    );
    return false;
  }

  // Create a temporary unique flag for derivable content
  const temporaryDeriveId = `derive-temp-id-${randomUUID()}`;

  // <T> is valid here
  for (const minifiedTree of minifiedTress) {
    // Clean the tree by removing null 'c' fields from JsxElements
    const cleanedTree = removeNullChildrenFields(minifiedTree);

    if (contextVariants) {
      for (const context of contextVariants) {
        updates.push({
          dataFormat: 'JSX',
          source: cleanedTree,
          metadata: {
            ...structuredClone(metadata),
            context,
            staticId: temporaryDeriveId,
          },
        });
      }
    } else {
      updates.push({
        dataFormat: 'JSX',
        source: cleanedTree,
        metadata: {
          ...structuredClone(metadata),
          ...(derivableTracker.isDerivable && { staticId: temporaryDeriveId }),
        },
      });
    }
  }
  return componentWarnings.size === 0;
}

function resolveDeriveFunctionInvocationFromBinding({
  calleeBinding,
  callee,
  config,
  state,
  output,
}: {
  calleeBinding: traverseModule.Binding;
  callee: t.Identifier;
  config: ConfigOptions;
  state: StateTracker;
  output: OutputCollector;
}): MultiplicationNode | null {
  // Stop recursive calls
  type RecursiveGuardCallback = () => MultiplicationNode | null;
  function withRecusionGuard({
    cb,
    filename,
    functionName,
  }: {
    cb: RecursiveGuardCallback;
    filename: string;
    functionName: string;
  }) {
    const cacheKey = `${filename}::${functionName}`;
    if (state.callStack.includes(cacheKey)) {
      noteGuardHit();
      output.errors.push(
        warnRecursiveFunctionCallSync(config.file, functionName)
      );
      return null;
    }
    state.callStack.push(cacheKey);
    const result = cb();
    state.callStack.pop();
    return result;
  }

  if (config.parsingOptions.manifestHelpers) {
    const found = findBindingFunction(
      calleeBinding,
      config.file,
      config.parsingOptions.manifestHelpers,
      new Set()
    );
    if (!found || found.reassigned) {
      output.warnings.add(
        warnFunctionNotFoundSync(
          config.file,
          callee.name,
          `${callee.loc?.start?.line}:${callee.loc?.start?.column}`
        )
      );
      return null;
    }
    return withRecusionGuard({
      filename: found.file,
      functionName: String(found.fn.node.start),
      cb: () =>
        processFunctionReturns({
          config: { ...config, file: found.file },
          state,
          output,
          path: found.fn,
        }),
    });
  }

  // check for recursive calls
  if (calleeBinding.path.isFunctionDeclaration()) {
    // Handle function declarations: function getSubject() { ... }
    const functionName = callee.name;
    const path = calleeBinding.path;
    return withRecusionGuard({
      filename: config.file,
      functionName,
      cb: () =>
        processFunctionReturns({
          config,
          state,
          output,
          path,
        }),
    });
  } else if (
    calleeBinding.path.isVariableDeclarator() &&
    calleeBinding.path.node.init &&
    (t.isArrowFunctionExpression(calleeBinding.path.node.init) ||
      t.isFunctionExpression(calleeBinding.path.node.init))
  ) {
    // Handle arrow functions assigned to variables: const getData = (t) => {...}
    const functionName = callee.name;
    const path = calleeBinding.path;
    return withRecusionGuard({
      filename: config.file,
      functionName,
      cb: () =>
        processVariableDeclarationNodePath({
          config,
          state,
          output,
          functionName,
          path,
        }),
    });
  } else if (state.importedFunctionsMap.has(callee.name)) {
    // Get the original function name
    let originalName: string | undefined;
    if (calleeBinding.path.isImportSpecifier()) {
      originalName = t.isIdentifier(calleeBinding.path.node.imported)
        ? calleeBinding.path.node.imported.name
        : calleeBinding.path.node.imported.value;
    } else if (calleeBinding.path.isImportDefaultSpecifier()) {
      originalName = calleeBinding.path.node.local.name;
    } else if (calleeBinding.path.isImportNamespaceSpecifier()) {
      originalName = calleeBinding.path.node.local.name;
    }

    // Function is being imported
    const importPath = state.importedFunctionsMap.get(callee.name)!;
    const filePath = resolveImportPath(
      config.file,
      importPath,
      config.parsingOptions,
      resolveImportPathCache
    );
    if (filePath && originalName) {
      const result = withRecusionGuard({
        filename: filePath,
        functionName: originalName,
        cb: () =>
          processFunctionInFile({
            config,
            state,
            output,
            filePath,
            functionName: originalName,
          }),
      });
      if (result !== null) {
        return result;
      }
    }
  }
  output.warnings.add(
    warnFunctionNotFoundSync(
      config.file,
      callee.name,
      `${callee.loc?.start?.line}:${callee.loc?.start?.column}`
    )
  );
  return null;
}

/**
 * Searches for a specific user-defined function in a file.
 * This is the resolution logic
 *
 * Handles multiple function declaration patterns:
 * - function getInfo() { ... }
 * - export function getInfo() { ... }
 * - const getInfo = () => { ... }
 *
 * If the function is not found in the file, follows re-exports (export * from './other')
 */
function processFunctionInFile({
  config,
  state,
  output,
  filePath,
  functionName,
}: {
  config: ConfigOptions;
  state: StateTracker;
  output: OutputCollector;
  filePath: string;
  functionName: string;
}): MultiplicationNode | null {
  return memoizedRead(
    processFunctionCache,
    `${filePath}::${functionName}`,
    output,
    (recorded) =>
      readFunctionInFile({
        config,
        state,
        output: { ...output, ...recorded },
        filePath,
        functionName,
      })
  );
}

function readFunctionInFile({
  config,
  state,
  output,
  filePath,
  functionName,
}: {
  config: ConfigOptions;
  state: StateTracker;
  output: OutputCollector;
  filePath: string;
  functionName: string;
}): MultiplicationNode | null {
  // Prevent infinite loops from circular re-exports
  if (state.visited && state.visited.has(filePath)) {
    noteGuardHit();
    return null;
  }
  state.visited?.add(filePath);

  let result: MultiplicationNode | null | undefined = undefined;
  try {
    const code = readSourceFile(filePath);
    const ast = parse(code, {
      sourceType: 'module',
      plugins: getSourceParserPlugins(filePath),
    });

    const pathsResult = getPathsAndAliases(ast, config.pkgs);
    const importAliases = { ...pathsResult.importAliases };
    // Merge translation component names into importAliases so
    // autoInsertJsxComponents can recognize user T/Var and skip them
    for (const {
      localName,
      originalName,
    } of pathsResult.translationComponentPaths) {
      importAliases[localName] = originalName;
    }

    // Auto-inject T/Var into the cross-file AST when enabled,
    // so that Derive extraction sees the same structure as same-file
    if (config.enableAutoJsxInjection) {
      ensureTAndVarImported(ast, importAliases);
      autoInsertJsxComponents(ast, importAliases);
    }

    // Collect all imports in this file to track cross-file function calls
    let importedFunctionsMap: Map<string, string> = new Map();
    traverse(ast, {
      Program(path) {
        importedFunctionsMap = buildImportMap(path);
      },
    });

    const reExports: string[] = [];

    const warnDuplicateFuncDef = (path: NodePath) => {
      output.warnings.add(
        warnDuplicateFunctionDefinitionSync(
          filePath,
          functionName,
          `${path.node.loc?.start?.line}:${path.node.loc?.start?.column}`
        )
      );
    };

    traverse(ast, {
      // Handle function declarations: function getInfo() { ... }
      FunctionDeclaration(path) {
        if (path.node.id?.name === functionName) {
          if (result !== undefined) return warnDuplicateFuncDef(path);
          result = processFunctionReturns({
            config: {
              importAliases,
              parsingOptions: config.parsingOptions,
              pkgs: config.pkgs,
              file: filePath,
              enableAutoJsxInjection: config.enableAutoJsxInjection,
            },
            state: {
              ...state,
              importedFunctionsMap,
            },
            output,
            path,
          });
        }
      },
      // Handle variable declarations: const getInfo = () => { ... }
      VariableDeclarator(path) {
        if (
          t.isIdentifier(path.node.id) &&
          path.node.id.name === functionName &&
          path.node.init &&
          (t.isArrowFunctionExpression(path.node.init) ||
            t.isFunctionExpression(path.node.init))
        ) {
          if (result !== undefined) return warnDuplicateFuncDef(path);
          result = processVariableDeclarationNodePath({
            config: {
              importAliases,
              parsingOptions: config.parsingOptions,
              pkgs: config.pkgs,
              file: filePath,
              enableAutoJsxInjection: config.enableAutoJsxInjection,
            },
            state: {
              ...state,
              importedFunctionsMap,
            },
            output,
            functionName,
            path,
          });
        }
      },
      // Collect re-exports: export * from './other'
      ExportAllDeclaration(path) {
        if (t.isStringLiteral(path.node.source)) {
          reExports.push(path.node.source.value);
        }
      },
      // Collect named re-exports: export { foo } from './other'
      ExportNamedDeclaration(path) {
        if (path.node.source && t.isStringLiteral(path.node.source)) {
          // Check if this export includes our function
          const exportsFunction = path.node.specifiers.some((spec) => {
            if (t.isExportSpecifier(spec)) {
              const exportedName = t.isIdentifier(spec.exported)
                ? spec.exported.name
                : spec.exported.value;
              return exportedName === functionName;
            }
            return false;
          });
          if (exportsFunction) {
            reExports.push(path.node.source.value);
          }
        }
      },
    });

    // If function not found, follow re-exports
    if (result === undefined && reExports.length > 0) {
      for (const reExportPath of reExports) {
        const resolvedPath = resolveImportPath(
          filePath,
          reExportPath,
          config.parsingOptions,
          resolveImportPathCache
        );
        if (resolvedPath) {
          const foundResult = processFunctionInFile({
            config: {
              importAliases,
              parsingOptions: config.parsingOptions,
              pkgs: config.pkgs,
              file: filePath,
              enableAutoJsxInjection: config.enableAutoJsxInjection,
            },
            state: {
              ...state,
              importedFunctionsMap,
            },
            output,
            filePath: resolvedPath,
            functionName,
          });
          if (foundResult != null) {
            result = foundResult;
            break;
          }
        }
      }
    }
  } catch {
    output.skippedFiles.push(filePath);
  }
  // A file is skipped only while it is being read, so a second function from it is read too.
  state.visited?.delete(filePath);
  return result !== undefined ? result : null;
}

function processFunctionReturns({
  config,
  state,
  output,
  path,
}: {
  config: ConfigOptions;
  state: StateTracker;
  output: OutputCollector;
  path: NodePath<t.Function>;
}): MultiplicationNode | null {
  const branches: MultiplicationNode['branches'] = [];
  visitReturns(path, config.parsingOptions, output.warnings, (value) => {
    const result = processDeriveExpression({
      config,
      state,
      output,
      expressionNodePath: value,
      scopeNode: value,
    });
    if (Array.isArray(result)) branches.push(...result);
    else branches.push(result);
    return result !== null || value.isNullLiteral();
  });
  return branches.length ? { nodeType: 'multiplication', branches } : null;
}

/**
 * Process a variable declaration of a function
 * const getInfo = () => { ... }
 *
 * IMPORTANT: the RHand value must be the function definition, or this will fail
 */
function processVariableDeclarationNodePath({
  config,
  state,
  output,
  functionName,
  path,
}: {
  config: ConfigOptions;
  state: StateTracker;
  output: OutputCollector;
  functionName: string;
  path: NodePath<t.VariableDeclarator>;
}): MultiplicationNode | null {
  // Enforce the Rhand is a function definition
  const arrowFunctionPath = path.get('init');
  if (!arrowFunctionPath.isArrowFunctionExpression()) {
    output.errors.push(
      warnInvalidDeriveInitSync(
        config.file,
        functionName,
        `${path.node.loc?.start?.line}:${path.node.loc?.start?.column}`
      )
    );
    return null;
  }

  const result = processFunctionReturns({
    config,
    state,
    output,
    path: arrowFunctionPath,
  });
  if (!result) {
    output.errors.push(
      warnMissingReturnSync(
        config.file,
        functionName,
        `${path.node.loc?.start?.line}:${path.node.loc?.start?.column}`
      )
    );
    return null;
  }
  return result;
}

function stringBranches(
  value: StringNode,
  mode: 'expression' | 'text'
): JsxTree | MultiplicationNode {
  // JSX folds whitespace only in source text, never in evaluated child strings.
  const strings = nodeToStrings(value).map((result) =>
    mode === 'expression' ? { nodeType: 'expression' as const, result } : result
  );
  if (!strings.length) return null;
  const [only] = strings;
  if (strings.length === 1 && only !== undefined) return only;
  return { nodeType: 'multiplication', branches: strings };
}

/**
 * Process a <Derive> expression
 */
function processDeriveExpression({
  config,
  state,
  output,
  expressionNodePath,
  scopeNode,
}: {
  config: ConfigOptions;
  state: StateTracker;
  output: OutputCollector;
  expressionNodePath: NodePath<t.Expression>;
  scopeNode: NodePath;
}): JsxTree | MultiplicationNode | (JsxTree | MultiplicationNode)[] {
  // Mark the derivable tracker as true
  state.derivableTracker.isDerivable = true;

  if (config.parsingOptions.manifestHelpers) {
    while (
      expressionNodePath.isTSAsExpression() ||
      expressionNodePath.isTSSatisfiesExpression() ||
      expressionNodePath.isTSNonNullExpression() ||
      expressionNodePath.isTSTypeAssertion()
    )
      expressionNodePath = expressionNodePath.get(
        'expression'
      ) as NodePath<t.Expression>;

    const numeric = numericChild(expressionNodePath.node, output);
    if (numeric !== undefined) return numeric;

    if (
      expressionNodePath.isStringLiteral() ||
      expressionNodePath.isTemplateLiteral() ||
      expressionNodePath.isBinaryExpression()
    ) {
      const node = parseStringExpression(
        expressionNodePath.node,
        expressionNodePath,
        config.file,
        config.parsingOptions,
        output.warnings,
        output.errors
      );
      if (node) return stringBranches(node, 'expression');
      output.unwrappedExpressions.push(generate(expressionNodePath.node).code);
      return null;
    }
  }

  // Remove parentheses if they exist
  if (t.isParenthesizedExpression(expressionNodePath.node)) {
    // ex: return (value)
    return processDeriveExpression({
      config,
      state,
      output,
      scopeNode,
      expressionNodePath: expressionNodePath.get('expression'),
    });
  } else if (
    t.isCallExpression(expressionNodePath.node) &&
    t.isIdentifier(expressionNodePath.node.callee)
  ) {
    // ex: return someFunc()
    const callee = expressionNodePath.node.callee;
    const calleeBinding = scopeNode.scope.getBinding(callee.name);
    if (!calleeBinding) {
      output.warnings.add(
        warnFunctionNotFoundSync(
          config.file,
          callee.name,
          `${callee.loc?.start?.line}:${callee.loc?.start?.column}`
        )
      );
      return null;
    }
    // Function is found
    return resolveDeriveFunctionInvocationFromBinding({
      calleeBinding,
      callee,
      config,
      state,
      output,
    });
  } else if (
    t.isAwaitExpression(expressionNodePath.node) &&
    t.isCallExpression(expressionNodePath.node.argument) &&
    t.isIdentifier(expressionNodePath.node.argument.callee)
  ) {
    // ex: return await someFunc()
    const callee = expressionNodePath.node.argument.callee;
    const calleeBinding = scopeNode.scope.getBinding(callee.name);
    if (!calleeBinding) {
      output.warnings.add(
        warnFunctionNotFoundSync(
          config.file,
          callee.name,
          `${callee.loc?.start?.line}:${callee.loc?.start?.column}`
        )
      );
      return null;
    }
    // Function is found
    return resolveDeriveFunctionInvocationFromBinding({
      calleeBinding,
      callee,
      config,
      state,
      output,
    });
  } else if (
    t.isJSXElement(expressionNodePath.node) ||
    t.isJSXFragment(expressionNodePath.node)
  ) {
    // ex: return <div>Jsx content</div>
    return buildJSXTree({
      node: expressionNodePath.node,
      helperPath: expressionNodePath,
      scopeNode,
      insideT: true,
      inDerive: true,
      config,
      state,
      output,
    });
  } else if (t.isConditionalExpression(expressionNodePath.node)) {
    // ex: return condition ? <div>Jsx content</div> : <div>Jsx content</div>
    // since two options here we must construct a new multiplication node
    const consequentNodePath = expressionNodePath.get('consequent');
    const alternateNodePath = expressionNodePath.get('alternate');
    const result: MultiplicationNode = {
      nodeType: 'multiplication' as const,
      branches: [consequentNodePath, alternateNodePath].flatMap(
        (expressionNodePath) => {
          const r = processDeriveExpression({
            config,
            state,
            output,
            scopeNode,
            expressionNodePath,
          });
          return Array.isArray(r) ? r : [r];
        }
      ),
    };
    return result;
  } else if (t.isIdentifier(expressionNodePath.node)) {
    // Resolve variable declarations: const label = cond ? "boy" : "girl"
    const name = expressionNodePath.node.name;
    const binding = scopeNode.scope.getBinding(name);

    if (
      binding &&
      binding.path.isVariableDeclarator() &&
      binding.path.node.init
    ) {
      // Reject destructuring patterns
      if (
        t.isObjectPattern(binding.path.node.id) ||
        t.isArrayPattern(binding.path.node.id)
      ) {
        output.errors.push(
          warnDeriveDestructuringSync(
            config.file,
            name,
            `${expressionNodePath.node.loc?.start?.line}:${expressionNodePath.node.loc?.start?.column}`
          )
        );
        return null;
      }

      // Enforce const-only
      const declaration = binding.path.parentPath;
      if (
        declaration?.isVariableDeclaration() &&
        declaration.node.kind !== 'const'
      ) {
        output.warnings.add(
          warnDeriveNonConstVariableSync(
            config.file,
            name,
            declaration.node.kind,
            `${expressionNodePath.node.loc?.start?.line}:${expressionNodePath.node.loc?.start?.column}`
          )
        );
        return null;
      }

      // JSX children keep null, booleans and elements when a helper result passes through a const.
      if (config.parsingOptions.manifestHelpers) {
        const init = binding.path.get('init');
        if (init.isExpression()) {
          const key = `${config.file}::binding:${binding.identifier.start}`;
          if (state.callStack.includes(key)) {
            output.errors.push(
              warnRecursiveFunctionCallSync(config.file, name)
            );
            return null;
          }
          return processDeriveExpression({
            config,
            state: { ...state, callStack: [...state.callStack, key] },
            output,
            expressionNodePath: init,
            scopeNode: init,
          });
        }
      }

      // Resolve via parseStringExpression (handles all derivable expression types)
      const errorsBefore = output.errors.length;
      const stringNode = parseStringExpression(
        binding.path.node.init,
        binding.path,
        config.file,
        config.parsingOptions,
        output.warnings,
        output.errors
      );
      if (stringNode) return stringBranches(stringNode, 'text');
      // parseStringExpression returned null — if it already pushed errors,
      // avoid double-reporting by skipping the buildJSXTree fallthrough.
      if (output.errors.length > errorsBefore) {
        return null;
      }
    }

    // Not resolvable — fall through to existing buildJSXTree behavior
    return buildJSXTree({
      node: expressionNodePath.node,
      helperPath: expressionNodePath,
      scopeNode,
      insideT: true,
      inDerive: true,
      config,
      state,
      output,
    });
  } else {
    return buildJSXTree({
      node: expressionNodePath.node,
      helperPath: expressionNodePath,
      scopeNode,
      insideT: true,
      inDerive: true,
      config,
      state,
      output,
    });
  }
}

/**
 * Auto JSX Insertion for CLI extraction.
 *
 * Inserts <T> and <Var> JSX elements into the AST so the extraction pipeline
 * can process them as if the user wrote them. This operates on raw JSX syntax
 * (JSXElement, JSXText, JSXExpressionContainer) — NOT compiled jsx() calls.
 *
 * Rules follow JSX_INSERTION_RULES.md from the compiler package.
 */
import * as t from '@babel/types';
import traverseModule, { NodePath } from '@babel/traverse';

const traverse: typeof traverseModule.default =
  traverseModule.default || traverseModule;
import { isStaticExpression } from '../../evaluateJsx.js';
import { resolveJsxTag } from './resolveJsxTag.js';
import {
  TRANSLATION_COMPONENT,
  INTERNAL_TRANSLATION_COMPONENT,
  INTERNAL_VAR_COMPONENT,
  VARIABLE_COMPONENTS,
  SELECT_COMPONENT,
  PLURAL_COMPONENTS,
  DEFAULT_GT_IMPORT_SOURCE,
  DERIVE_COMPONENT,
  SELECT_CONTROL_PROPS,
  PLURAL_CONTROL_PROPS,
} from '../constants.js';

/** Tracks which AST nodes were auto-inserted by this module */
const autoInsertedNodes = new WeakSet<t.Node>();

/** Check if a node was auto-inserted */
export function isAutoInserted(node: t.Node): boolean {
  return autoInsertedNodes.has(node);
}

// ===== Public API ===== //

/**
 * Ensure GtInternalTranslateJsx and GtInternalVar are imported in the AST.
 * Adds: import { GtInternalTranslateJsx, GtInternalVar } from 'gt-react';
 * These are distinct from user T/Var so there's no ambiguity.
 *
 * Updates importAliases in-place.
 */
export function ensureTAndVarImported(
  ast: t.File,
  importAliases: Record<string, string>
): void {
  // Check if internal components are already imported
  const hasInternalT = Object.values(importAliases).includes(
    INTERNAL_TRANSLATION_COMPONENT
  );
  const hasInternalVar = Object.values(importAliases).includes(
    INTERNAL_VAR_COMPONENT
  );

  if (hasInternalT && hasInternalVar) return;

  const specifiers: t.ImportSpecifier[] = [];
  if (!hasInternalT) {
    specifiers.push(
      t.importSpecifier(
        t.identifier(INTERNAL_TRANSLATION_COMPONENT),
        t.identifier(INTERNAL_TRANSLATION_COMPONENT)
      )
    );
    importAliases[INTERNAL_TRANSLATION_COMPONENT] =
      INTERNAL_TRANSLATION_COMPONENT;
  }
  if (!hasInternalVar) {
    specifiers.push(
      t.importSpecifier(
        t.identifier(INTERNAL_VAR_COMPONENT),
        t.identifier(INTERNAL_VAR_COMPONENT)
      )
    );
    importAliases[INTERNAL_VAR_COMPONENT] = INTERNAL_VAR_COMPONENT;
  }

  const importDecl = t.importDeclaration(
    specifiers,
    t.stringLiteral(DEFAULT_GT_IMPORT_SOURCE)
  );

  traverse(ast, {
    Program(path) {
      path.unshiftContainer('body', importDecl);
      path.stop();
    },
  });
}

/**
 * Traverse the AST and insert GtInternalTranslateJsx and GtInternalVar JSX elements following
 * the insertion rules. Uses deliberate children traversal.
 *
 * Every inserted node gets node._autoInserted = true.
 */
export function autoInsertJsxComponents(
  ast: t.File,
  importAliases: Record<string, string>
): void {
  const processedNodes = new WeakSet<t.Node>();
  const tLocalName = getLocalName(
    importAliases,
    INTERNAL_TRANSLATION_COMPONENT
  );
  const varLocalName = getLocalName(importAliases, INTERNAL_VAR_COMPONENT);

  traverse(ast, {
    'JSXElement|JSXFragment'(path) {
      unfoldListChild(path.node as t.JSXElement | t.JSXFragment);
    },
    // What TypeScript compiles away: {'Hello' as const} is the string
    'TSAsExpression|TSSatisfiesExpression|TSNonNullExpression|TSTypeAssertion'(
      path
    ) {
      if (path.findParent((parent) => parent.isJSXExpressionContainer())) {
        path.replaceWith(withoutAssertion(path.node as t.Expression));
      }
    },
  });
  traverse(ast, {
    JSXElement(path) {
      if (processedNodes.has(path.node)) return;
      processJsxElement({
        path,
        insideAutoT: false,
        importAliases,
        processedNodes,
        tLocalName,
        varLocalName,
      });
    },
    JSXFragment(path) {
      if (processedNodes.has(path.node)) return;
      processJsxFragment({
        path,
        insideAutoT: false,
        importAliases,
        processedNodes,
        tLocalName,
        varLocalName,
      });
    },
  });
}

// ===== Core recursive functions ===== //

interface InsertionContext {
  insideAutoT: boolean;
  importAliases: Record<string, string>;
  processedNodes: WeakSet<t.Node>;
  tLocalName: string;
  varLocalName: string;
}

function processJsxElement({
  path,
  insideAutoT,
  importAliases,
  processedNodes,
  tLocalName,
  varLocalName,
}: { path: NodePath<t.JSXElement> } & InsertionContext): void {
  processedNodes.add(path.node);

  // Get component type. The binding at the tag decides, so a name the
  // enclosing scope rebinds is not read as the GT component of that name.
  const typeName = getElementTypeName(path.node);
  const canonicalName = getCanonicalName(path, typeName, importAliases);

  // User T → mark all descendants, hands off
  if (canonicalName === TRANSLATION_COMPONENT) {
    markDescendantJsx(path, processedNodes);
    return;
  }

  // Select/Plural/Derive → opaque, process props for dynamic Var
  // Must be checked BEFORE user variable check because Derive is in VARIABLE_COMPONENTS
  if (
    canonicalName === SELECT_COMPONENT ||
    PLURAL_COMPONENTS.has(canonicalName) ||
    canonicalName === DERIVE_COMPONENT
  ) {
    if (!insideAutoT) {
      // Root-level opaque component — wrap in _T
      const tWrapper = createTWrapper([path.node], tLocalName);
      processedNodes.add(tWrapper);
      path.replaceWith(tWrapper);
    }
    processOpaqueComponentProps({
      path,
      insideAutoT: true,
      importAliases,
      processedNodes,
      tLocalName,
      varLocalName,
      canonicalName,
    });
    return;
  }

  // User Var/Num/Currency/DateTime → mark descendants, hands off
  if (canonicalName && VARIABLE_COMPONENTS.includes(canonicalName)) {
    markDescendantJsx(path, processedNodes);
    return;
  }

  // Process children
  processElementChildren({
    path,
    insideAutoT,
    importAliases,
    processedNodes,
    tLocalName,
    varLocalName,
  });
}

function processJsxFragment({
  path,
  insideAutoT,
  importAliases,
  processedNodes,
  tLocalName,
  varLocalName,
}: { path: NodePath<t.JSXFragment> } & InsertionContext): void {
  processedNodes.add(path.node);

  // Fragments are treated like regular elements
  processFragmentChildren({
    path,
    insideAutoT,
    importAliases,
    processedNodes,
    tLocalName,
    varLocalName,
  });
}

// ===== Children processing ===== //

function processElementChildren({
  path,
  insideAutoT,
  importAliases,
  processedNodes,
  tLocalName,
  varLocalName,
}: { path: NodePath<t.JSXElement> } & InsertionContext): void {
  const children = path.node.children;
  const ctx: InsertionContext = {
    insideAutoT,
    importAliases,
    processedNodes,
    tLocalName,
    varLocalName,
  };

  const hasText = hasTranslatableText(children);
  const hasOpaque = hasOpaqueGTChild(path, children, importAliases);
  const shouldClaimT = !insideAutoT && (hasText || hasOpaque);

  if (shouldClaimT) {
    // Process children: wrap dynamic expressions in Var, recurse into child elements
    const childPaths = path.get('children');
    for (const childPath of childPaths) {
      processChild(childPath, { ...ctx, insideAutoT: true });
    }
    // Wrap all children in <T>
    wrapChildrenInT(path, tLocalName, processedNodes);
  } else if (insideAutoT) {
    // Inside a T region: wrap dynamic expressions, recurse
    const childPaths = path.get('children');
    for (const childPath of childPaths) {
      processChild(childPath, ctx);
    }
  } else {
    wrapChildrenAttributeInT(path, tLocalName, processedNodes);
    // No text, no opaque, not inside T: just recurse into child elements
    const childPaths = path.get('children');
    for (const childPath of childPaths) {
      if (childPath.isJSXElement() && !processedNodes.has(childPath.node)) {
        processJsxElement({ path: childPath, ...ctx });
      } else if (
        childPath.isJSXFragment() &&
        !processedNodes.has(childPath.node)
      ) {
        processJsxFragment({ path: childPath, ...ctx });
      }
    }
  }
}

function processFragmentChildren({
  path,
  insideAutoT,
  importAliases,
  processedNodes,
  tLocalName,
  varLocalName,
}: { path: NodePath<t.JSXFragment> } & InsertionContext): void {
  const children = path.node.children;
  const ctx: InsertionContext = {
    insideAutoT,
    importAliases,
    processedNodes,
    tLocalName,
    varLocalName,
  };

  const hasText = hasTranslatableText(children);
  const hasOpaque = hasOpaqueGTChild(path, children, importAliases);
  const shouldClaimT = !insideAutoT && (hasText || hasOpaque);

  if (shouldClaimT) {
    const childPaths = path.get('children');
    for (const childPath of childPaths) {
      processChild(childPath, { ...ctx, insideAutoT: true });
    }
    wrapFragmentChildrenInT(path, tLocalName, processedNodes);
  } else if (insideAutoT) {
    const childPaths = path.get('children');
    for (const childPath of childPaths) {
      processChild(childPath, ctx);
    }
  } else {
    const childPaths = path.get('children');
    for (const childPath of childPaths) {
      if (childPath.isJSXElement() && !processedNodes.has(childPath.node)) {
        processJsxElement({ path: childPath, ...ctx });
      } else if (
        childPath.isJSXFragment() &&
        !processedNodes.has(childPath.node)
      ) {
        processJsxFragment({ path: childPath, ...ctx });
      }
    }
  }
}

function processChild(childPath: NodePath, ctx: InsertionContext): void {
  const jsxPath = childPath.isJSXExpressionContainer()
    ? childPath.get('expression')
    : childPath;
  if (jsxPath.isJSXElement() && !ctx.processedNodes.has(jsxPath.node)) {
    processJsxElement({ path: jsxPath, ...ctx });
  } else if (jsxPath.isJSXFragment() && !ctx.processedNodes.has(jsxPath.node)) {
    processJsxFragment({ path: jsxPath, ...ctx });
  } else if (
    childPath.isJSXExpressionContainer() &&
    ctx.insideAutoT &&
    needsVarWrapping(childPath.node)
  ) {
    // Wrap dynamic expression in <Var>
    const varWrapper = createVarWrapper(
      childPath.node,
      ctx.varLocalName,
      ctx.processedNodes
    );
    childPath.replaceWith(varWrapper);
    ctx.processedNodes.add(varWrapper);
  }
}

// ===== Opaque component props ===== //

function processOpaqueComponentProps({
  path,
  insideAutoT,
  importAliases,
  processedNodes,
  tLocalName,
  varLocalName,
  canonicalName,
}: {
  path: NodePath<t.JSXElement>;
  canonicalName: string | undefined;
} & InsertionContext): void {
  // Select/Plural children (not rendered, still extracted) — process element-by-element before marking
  if (
    insideAutoT &&
    (canonicalName === SELECT_COMPONENT || PLURAL_COMPONENTS.has(canonicalName))
  ) {
    const childPaths = path.get('children');
    for (const childPath of childPaths) {
      processChild(childPath, {
        insideAutoT: true,
        importAliases,
        processedNodes,
        tLocalName,
        varLocalName,
      });
    }
  }

  if (!insideAutoT) {
    markDescendantJsx(path, processedNodes);
    return;
  }

  const ctx: InsertionContext = {
    insideAutoT: true,
    importAliases,
    processedNodes,
    tLocalName,
    varLocalName,
  };

  // Wrap dynamic prop values in <Var>, skipping control props.
  // This must happen BEFORE markDescendantJsx so that JSX inside auto-inserted
  // _Var wrappers stays unmarked for the top-level visitor to process independently.
  const attrs = path.get('openingElement').get('attributes');
  for (const attrPath of attrs) {
    if (!attrPath.isJSXAttribute()) continue;

    // Determine prop name and skip control props
    const nameNode = attrPath.node.name;
    const propName = t.isJSXIdentifier(nameNode) ? nameNode.name : null;
    if (isControlProp(canonicalName, propName)) continue;

    const valuePath = attrPath.get('value');
    if (!valuePath.isJSXExpressionContainer()) continue;

    const expr = valuePath.node.expression;

    // Content prop with JSX value — recurse into children for Var-wrapping
    if (t.isJSXElement(expr) || t.isJSXFragment(expr)) {
      const exprPath = (valuePath as NodePath<t.JSXExpressionContainer>).get(
        'expression'
      );
      if (exprPath.isJSXElement() || exprPath.isJSXFragment()) {
        const childPaths = (
          exprPath as NodePath<t.JSXElement | t.JSXFragment>
        ).get('children');
        for (const childPath of childPaths) {
          processChild(childPath, ctx);
        }
      }
      continue;
    }

    // Non-JSX dynamic value — wrap in Var
    if (needsVarWrapping(valuePath.node)) {
      const varWrapper = createVarWrapper(
        valuePath.node,
        varLocalName,
        processedNodes
      );
      valuePath.replaceWith(varWrapper);
      processedNodes.add(varWrapper);
    }
  }

  // Mark remaining descendant JSX as processed, but skip auto-inserted nodes
  // so the top-level visitor can still discover JSX inside _Var wrappers.
  // For Derive, only mark props — leave children unmarked so the
  // top-level visitor can independently process them (e.g. Select/Plural
  // inside Derive should get their own _T, matching compiler behavior).
  if (canonicalName === DERIVE_COMPONENT) {
    for (const attrPath of path.get('openingElement').get('attributes')) {
      attrPath.traverse({
        JSXElement(childPath) {
          processedNodes.add(childPath.node);
        },
        JSXFragment(childPath) {
          processedNodes.add(childPath.node);
        },
      });
    }
  } else {
    markDescendantJsx(path, processedNodes);
  }
}

function isControlProp(
  canonicalName: string | undefined,
  propName: string | null
): boolean {
  if (!propName) return false;
  if (canonicalName === SELECT_COMPONENT) {
    return SELECT_CONTROL_PROPS.has(propName) || propName.startsWith('data-');
  }
  if (PLURAL_COMPONENTS.has(canonicalName)) {
    return PLURAL_CONTROL_PROPS.has(propName);
  }
  return false;
}

// ===== Helper functions ===== //

function getElementTypeName(element: t.JSXElement): string | null {
  const name = element.openingElement.name;
  if (t.isJSXIdentifier(name)) return name.name;
  return null;
}

function getLocalName(
  importAliases: Record<string, string>,
  canonicalName: string
): string {
  const entry = Object.entries(importAliases).find(
    ([, v]) => v === canonicalName
  );
  return entry ? entry[0] : canonicalName;
}

function hasTranslatableText(children: t.Node[]): boolean {
  return children.some((child) => {
    if (t.isJSXText(child)) return child.value.trim().length > 0;
    if (!t.isJSXExpressionContainer(child)) return false;
    const { expression } = child;
    if (t.isStringLiteral(expression)) {
      return expression.value.trim().length > 0;
    }
    return (
      t.isTemplateLiteral(expression) &&
      expression.expressions.length === 0 &&
      (expression.quasis[0]?.value.cooked ?? '').trim().length > 0
    );
  });
}

function hasOpaqueGTChild(
  path: NodePath<t.JSXElement | t.JSXFragment>,
  children: t.Node[],
  importAliases: Record<string, string>
): boolean {
  const childPaths = path.get('children');
  return children.some((child, index) => {
    const wrapped = t.isJSXExpressionContainer(child);
    const element = wrapped ? child.expression : child;
    if (!t.isJSXElement(element)) return false;
    const childPath = wrapped
      ? childPaths[index].get('expression')
      : childPaths[index];
    const canonical = getCanonicalName(
      childPath as NodePath,
      getElementTypeName(element),
      importAliases
    );
    return (
      canonical === SELECT_COMPONENT ||
      PLURAL_COMPONENTS.has(canonical) ||
      canonical === DERIVE_COMPONENT
    );
  });
}

/**
 * Resolves the GT component a tag renders, or undefined when the tag is not one.
 * The binding at the tag decides, so two functions can award one local name to
 * different GT exports.
 */
function getCanonicalName(
  path: NodePath,
  typeName: string | null,
  importAliases: Record<string, string>
): string | undefined {
  const { canonical, shadowed } = resolveJsxTag(path, typeName, importAliases);
  return shadowed ? undefined : canonical;
}

function needsVarWrapping(container: t.JSXExpressionContainer): boolean {
  const expr = container.expression;
  if (t.isJSXEmptyExpression(expr)) return false;

  // The plugin reads only a negative number as text; typeof 42 is a value
  if (
    t.isUnaryExpression(expr) &&
    !(expr.operator === '-' && t.isNumericLiteral(expr.argument))
  ) {
    return true;
  }

  // Use isStaticExpression to check — if static, no wrapping needed
  const analysis = isStaticExpression(expr, true);
  if (analysis.isStatic) return false;

  // JSX elements/fragments inside expressions are not dynamic — they're valid children
  if (t.isJSXElement(expr) || t.isJSXFragment(expr)) return false;

  return true;
}

// ===== AST construction ===== //

function createTWrapper(
  children: t.JSXElement['children'],
  tName: string
): t.JSXElement {
  const element = t.jsxElement(
    t.jsxOpeningElement(t.jsxIdentifier(tName), []),
    t.jsxClosingElement(t.jsxIdentifier(tName)),
    children
  );
  autoInsertedNodes.add(element);
  return element;
}

function createVarWrapper(
  child: t.JSXExpressionContainer,
  varName: string,
  processedNodes: WeakSet<t.Node>
): t.JSXExpressionContainer {
  const varElement = t.jsxElement(
    t.jsxOpeningElement(t.jsxIdentifier(varName), []),
    t.jsxClosingElement(t.jsxIdentifier(varName)),
    [child]
  );
  autoInsertedNodes.add(varElement);
  processedNodes.add(varElement);
  return t.jsxExpressionContainer(varElement);
}

function wrapChildrenInT(
  elementPath: NodePath<t.JSXElement>,
  tName: string,
  processedNodes: WeakSet<t.Node>
): void {
  const children = [...elementPath.node.children];
  const tWrapper = createTWrapper(children, tName);
  processedNodes.add(tWrapper);
  elementPath.node.children = [tWrapper];
}

/** `<p children="text" />` compiles to the same call as `<p>text</p>`, so the text claims its element. */
function wrapChildrenAttributeInT(
  elementPath: NodePath<t.JSXElement>,
  tName: string,
  processedNodes: WeakSet<t.Node>
): void {
  if (hasNestedChildren(elementPath.node.children)) return;
  const attribute =
    elementPath.node.openingElement.attributes.find(isChildrenAttribute);
  const text = t.isStringLiteral(attribute?.value)
    ? t.jsxExpressionContainer(t.stringLiteral(attribute.value.value))
    : attribute?.value;
  if (
    !attribute ||
    !t.isJSXExpressionContainer(text) ||
    !hasTranslatableText([text])
  ) {
    return;
  }
  const tWrapper = createTWrapper([text], tName);
  processedNodes.add(tWrapper);
  attribute.value = t.jsxExpressionContainer(tWrapper);
}

/** Whether the JSX transform emits children for the element, which replace a `children` attribute. */
function hasNestedChildren(children: t.Node[]): boolean {
  return children.some(isEmittedChild);
}

/** Whether the JSX transform emits a child: it drops a line break with its indentation, and a comment. */
function isEmittedChild(child: t.Node): boolean {
  if (t.isJSXText(child)) {
    return !(child.value.includes('\n') && /^[ \t\r\n]*$/.test(child.value));
  }
  return !(
    t.isJSXExpressionContainer(child) &&
    t.isJSXEmptyExpression(child.expression)
  );
}

function withoutAssertion(expression: t.Expression): t.Expression {
  return t.isTSAsExpression(expression) ||
    t.isTSSatisfiesExpression(expression) ||
    t.isTSNonNullExpression(expression) ||
    t.isTSTypeAssertion(expression)
    ? withoutAssertion(expression.expression)
    : expression;
}

/**
 * `<p>{["Hello ", name]}</p>` and `<p children={["Hello ", name]} />` compile
 * to the same call as `<p>Hello {name}</p>`, so a list that is the only child
 * becomes the children it lists, without the items React renders nothing
 * for. A list that leaves fewer than two compiles to a list no written-out
 * children compile to, and stays one value.
 */
function unfoldListChild(node: t.JSXElement | t.JSXFragment): void {
  const emitted = node.children.filter(isEmittedChild);
  const attributes = t.isJSXElement(node) ? node.openingElement.attributes : [];
  const attribute =
    emitted.length === 0 ? attributes.find(isChildrenAttribute) : undefined;
  const only = attribute ? attribute.value : emitted[0];
  if (
    emitted.length > 1 ||
    !t.isJSXExpressionContainer(only) ||
    !t.isExpression(only.expression)
  ) {
    return;
  }
  const list = withoutAssertion(only.expression);
  if (!t.isArrayExpression(list)) return;
  const elements: t.Expression[] = [];
  for (const element of list.elements) {
    // A spread or a hole does not say how many children it stands for
    if (!t.isExpression(element)) return;
    const item = withoutAssertion(element);
    if (
      !t.isBooleanLiteral(item) &&
      !t.isNullLiteral(item) &&
      !t.isIdentifier(item, { name: 'undefined' })
    ) {
      elements.push(item);
    }
  }
  if (elements.length < 2) return;
  if (attribute && t.isJSXElement(node)) {
    attributes.splice(attributes.indexOf(attribute), 1);
    node.openingElement.selfClosing = false;
    node.closingElement ??= t.jsxClosingElement(
      t.cloneNode(node.openingElement.name)
    );
  }
  node.children = elements.map((element) =>
    t.isJSXElement(element) || t.isJSXFragment(element)
      ? element
      : t.jsxExpressionContainer(element)
  );
}

function isChildrenAttribute(
  attribute: t.JSXAttribute | t.JSXSpreadAttribute
): attribute is t.JSXAttribute {
  return (
    t.isJSXAttribute(attribute) &&
    t.isJSXIdentifier(attribute.name, { name: 'children' })
  );
}

function wrapFragmentChildrenInT(
  fragmentPath: NodePath<t.JSXFragment>,
  tName: string,
  processedNodes: WeakSet<t.Node>
): void {
  const children = [...fragmentPath.node.children];
  const tWrapper = createTWrapper(children, tName);
  processedNodes.add(tWrapper);
  fragmentPath.node.children = [tWrapper];
}

// ===== Marking descendants as processed ===== //

function markDescendantJsx(
  path: NodePath<t.JSXElement | t.JSXFragment>,
  processedNodes: WeakSet<t.Node>
): void {
  path.traverse({
    JSXElement(childPath) {
      // Don't mark JSX inside auto-inserted _Var — the top-level visitor
      // needs to find and process those independently
      if (autoInsertedNodes.has(childPath.node)) {
        childPath.skip();
        return;
      }
      processedNodes.add(childPath.node);
    },
    JSXFragment(childPath) {
      if (autoInsertedNodes.has(childPath.node)) {
        childPath.skip();
        return;
      }
      processedNodes.add(childPath.node);
    },
  });
}

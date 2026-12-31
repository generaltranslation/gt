import traverse, { type NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import {
  REACT_COMPONENTS,
  REACT_FUNCTION_VALUES,
  REACT_FUNTIONS,
  REACT_IMPORT_SOURCES,
} from '../../utils/constants/react/constants';
import { importsValue } from '../../utils/parsing/importsValue';

type JsxNode = t.JSXElement | t.JSXFragment;

const IMPORTED = {
  jsx: REACT_FUNTIONS.jsx,
  jsxs: REACT_FUNTIONS.jsxs,
  Fragment: REACT_COMPONENTS.Fragment,
};

/**
 * A copy of a file with its JSX written as the calls a JSX transform makes of
 * it, which is what the passes read, and where each call came from in the
 * file itself, which is what they write to.
 */
export type LoweredJsx = {
  ast: t.File;
  /** The element or fragment each call was written as. */
  elements: Map<t.CallExpression, JsxNode>;
  /** The node of the file that a node of the copy is a copy of. */
  sourceOf: (node: t.Node) => t.Node | undefined;
};

/**
 * Whether no JSX transform has run on a file yet: it holds JSX and imports
 * nothing of the JSX runtime to call. A file that does both is read as
 * compiled, so its calls keep their hashes and its JSX is left to the browser.
 */
export function holdsSourceJsx(ast: t.File): boolean {
  const callsRuntime = importsValue(
    ast,
    [REACT_IMPORT_SOURCES.JSX_RUNTIME, REACT_IMPORT_SOURCES.JSX_DEV_RUNTIME],
    REACT_FUNCTION_VALUES
  );
  if (callsRuntime) return false;
  return t.traverseFast(ast, (node) => {
    if (t.isJSXElement(node) || t.isJSXFragment(node)) {
      return t.traverseFast.stop;
    }
  });
}

/**
 * Lowers a copy of the file the way the automatic JSX runtime does, so the
 * passes see what React will receive whatever transform runs afterwards.
 */
export function lowerJsx(source: t.File): LoweredJsx {
  const ast = t.cloneNode(source, true);
  const written = pairNodes(ast, source);
  const elements: LoweredJsx['elements'] = new Map();
  const names: Partial<Record<'jsx' | 'jsxs' | 'Fragment', t.Identifier>> = {};

  const lower = (path: NodePath<JsxNode>) => {
    const { node } = path;
    const children = t.react.buildChildren(node).map((child) =>
      // {...children} has no call form in the automatic runtime
      t.isJSXSpreadChild(child) ? t.spreadElement(child.expression) : child
    );
    const props: (t.ObjectProperty | t.SpreadElement)[] = [];
    let key: t.Expression | undefined;
    if (t.isJSXElement(node)) {
      for (const attribute of node.openingElement.attributes) {
        if (t.isJSXSpreadAttribute(attribute)) {
          props.push(
            t.inherits(t.spreadElement(attribute.argument), attribute)
          );
          continue;
        }
        const value = lowerAttributeValue(attribute.value);
        if (t.isJSXIdentifier(attribute.name, { name: 'key' })) {
          key = value;
          continue;
        }
        // Children between the tags replace a `children` attribute
        if (children.length > 0 && isChildrenAttribute(attribute)) continue;
        props.push(
          t.inherits(
            t.objectProperty(lowerAttributeName(attribute.name), value),
            attribute
          )
        );
      }
    }
    if (children.length > 0) {
      const [only] = children;
      props.push(
        t.objectProperty(
          t.identifier('children'),
          only && children.length === 1 && !t.isSpreadElement(only)
            ? only
            : t.arrayExpression(children)
        )
      );
    }
    const callee = children.length > 1 ? 'jsxs' : 'jsx';
    const call = t.inherits(
      t.callExpression(t.cloneNode((names[callee] ??= uid(path, callee))), [
        t.isJSXElement(node)
          ? lowerElementName(node.openingElement.name)
          : t.cloneNode((names.Fragment ??= uid(path, 'Fragment'))),
        t.objectExpression(props),
        ...(key ? [key] : []),
      ]),
      node
    );
    const origin = written.get(node);
    if (origin) elements.set(call, origin as JsxNode);
    // An element given as an attribute without braces: icon=<Icon />
    path.replaceWith(
      path.parentPath.isJSXAttribute() ? t.jsxExpressionContainer(call) : call
    );
    // Babel requeues replacements, but on exit every descendant has already been lowered.
    path.skip();
  };

  // What TypeScript compiles away, so the passes read `'Hello' as const` as the string it is
  const dropType = (
    path: NodePath<
      | t.TSAsExpression
      | t.TSSatisfiesExpression
      | t.TSNonNullExpression
      | t.TSTypeAssertion
    >
  ) => {
    // A wrapper around the value goes around its assertion too
    const origin = written.get(path.node);
    if (origin) written.set(path.node.expression, origin);
    path.replaceWith(path.node.expression);
    path.skip();
  };
  traverse(ast, {
    TSAsExpression: { exit: dropType },
    TSSatisfiesExpression: { exit: dropType },
    TSNonNullExpression: { exit: dropType },
    TSTypeAssertion: { exit: dropType },
    JSXElement: { exit: lower },
    JSXFragment: { exit: lower },
    Program: {
      exit(path) {
        const specifiers = (['jsx', 'jsxs', 'Fragment'] as const).flatMap(
          (name) =>
            names[name]
              ? [t.importSpecifier(names[name], t.identifier(IMPORTED[name]))]
              : []
        );
        if (specifiers.length === 0) return;
        const [added] = path.unshiftContainer(
          'body',
          t.importDeclaration(
            specifiers,
            t.stringLiteral(REACT_IMPORT_SOURCES.JSX_RUNTIME)
          )
        );
        // The passes look these names up in the scope Babel keeps for this copy
        path.scope.registerDeclaration(added);
      },
    },
  });
  return { ast, elements, sourceOf: (node) => written.get(node) };
}

function uid(path: NodePath, name: string): t.Identifier {
  return path.scope.getProgramParent().generateUidIdentifier(name);
}

function lowerElementName(name: t.JSXOpeningElement['name']): t.Expression {
  if (t.isJSXNamespacedName(name)) {
    return t.stringLiteral(`${name.namespace.name}:${name.name.name}`);
  }
  if (t.isJSXMemberExpression(name)) {
    // The object of a member is a variable whatever its case: <ui.Box>
    const object = t.isJSXIdentifier(name.object)
      ? name.object.name === 'this'
        ? t.thisExpression()
        : t.identifier(name.object.name)
      : lowerElementName(name.object);
    return t.memberExpression(object, t.identifier(name.property.name));
  }
  if (name.name === 'this') return t.thisExpression();
  // A lowercase name is a host element, as the JSX transform has it
  return /^[a-z]/.test(name.name) || name.name.includes('-')
    ? t.stringLiteral(name.name)
    : t.inherits(t.identifier(name.name), name);
}

function lowerAttributeName(
  name: t.JSXAttribute['name']
): t.Identifier | t.StringLiteral {
  if (t.isJSXNamespacedName(name)) {
    return t.stringLiteral(`${name.namespace.name}:${name.name.name}`);
  }
  return t.isValidIdentifier(name.name, false)
    ? t.identifier(name.name)
    : t.stringLiteral(name.name);
}

/** Whether an attribute gives an element its children: <p children="Hello" />. */
export function isChildrenAttribute(
  attribute: t.JSXAttribute | t.JSXSpreadAttribute
): attribute is t.JSXAttribute {
  return (
    t.isJSXAttribute(attribute) &&
    t.isJSXIdentifier(attribute.name, { name: 'children' })
  );
}

export function lowerAttributeValue(
  value: t.JSXAttribute['value']
): t.Expression {
  if (!value) return t.booleanLiteral(true);
  // As it is written, line breaks included: the CLI and esbuild keep them, where Babel's JSX transform makes each a space
  if (t.isStringLiteral(value)) return t.stringLiteral(value.value);
  // Braces, which an element given without them has been put in by now
  return t.isJSXExpressionContainer(value) &&
    !t.isJSXEmptyExpression(value.expression)
    ? value.expression
    : t.booleanLiteral(true);
}

/** Walks a copy and its original together: which node each node of the copy is a copy of. */
function pairNodes(copy: t.Node, original: t.Node): Map<t.Node, t.Node> {
  const pairs = new Map<t.Node, t.Node>();
  const walk = (a: t.Node, b: t.Node) => {
    pairs.set(a, b);
    a.start = b.start;
    a.end = b.end;
    for (const key of t.VISITOR_KEYS[a.type] ?? []) {
      const left = (a as unknown as Record<string, unknown>)[key];
      const right = (b as unknown as Record<string, unknown>)[key];
      if (Array.isArray(left) && Array.isArray(right)) {
        left.forEach((node, index) => node && walk(node, right[index]));
      } else if (left && right) {
        walk(left as t.Node, right as t.Node);
      }
    }
  };
  walk(copy, original);
  return pairs;
}

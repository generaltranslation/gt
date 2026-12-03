import traverse, { type NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import {
  hasKey,
  type JsxInsertion,
} from '../../processing/jsx-insertion/processCallExpression';
import { GT_COMPONENT_TYPES } from '../../utils/constants/gt/constants';
import { REACT_IMPORT_SOURCES } from '../../utils/constants/react/constants';
import { objectPropertyMatchesName } from '../../utils/parsing/getObjectPropertyFromObjectExpression';
import {
  isChildrenAttribute,
  lowerAttributeValue,
  type LoweredJsx,
} from './lowerJsx';

/**
 * Writes onto the file's own JSX what the passes wrote onto its lowered copy:
 * the `_hash` of each <T>, the components automatic JSX translation wrapped
 * around text and values, and the import of those components.
 */
export function writeBack(
  source: t.File,
  { ast: lowered, elements, sourceOf }: LoweredJsx,
  insertions: JsxInsertion[]
): void {
  for (const [call, element] of elements) {
    if (!t.isJSXElement(element)) continue;
    const hash = injectedHash(call);
    if (hash !== undefined) {
      element.openingElement.attributes.push(hashAttribute(hash));
    }
    const spliced = injectedSpliced(call);
    if (spliced !== undefined) {
      element.openingElement.attributes.push(
        splicedAttribute(spliced.placeholder, spliced.lazy)
      );
    }
  }
  if (insertions.length === 0) return;

  const written = new Map<t.Node, JsxInsertion>();
  for (const insertion of insertions) {
    const at =
      insertion.around === 'value'
        ? sourceOf(insertion.of)
        : elements.get(insertion.of);
    // Every wrapper is around something the file wrote; one that is not would leave the hash describing JSX the file does not hold.
    if (!at) throw new Error('A JSX insertion has no place in the source');
    written.set(at, insertion);
  }
  const translate = (
    wrapper: t.CallExpression,
    children: t.JSXElement['children']
  ) => {
    const hash = injectedHash(wrapper);
    const spliced = injectedSpliced(wrapper);
    return wrap(GT_COMPONENT_TYPES.GtInternalTranslateJsx, children, [
      ...(hash === undefined ? [] : [hashAttribute(hash)]),
      ...(spliced === undefined
        ? []
        : [splicedAttribute(spliced.placeholder, spliced.lazy)]),
    ]);
  };
  const wrapElement = (path: NodePath<t.JSXElement | t.JSXFragment>) => {
    const { node } = path;
    const insertion = written.get(node);
    written.delete(node);
    if (insertion?.around === 'element') {
      const wrapped = translate(insertion.wrapper, [node]);
      // The pass moved the key onto the wrapper, which is what a list now holds
      if (hasKey(insertion.wrapper) && t.isJSXElement(node)) {
        const { attributes } = node.openingElement;
        // Every key it is given, so the JSX transform still takes the last of two
        wrapped.openingElement.attributes.unshift(...attributes.filter(isKey));
        node.openingElement.attributes = attributes.filter(
          (attribute) => !isKey(attribute)
        );
      }
      path.replaceWith(wrapped);
    } else if (insertion?.around === 'children') {
      // The children were written between the tags, or as an attribute: <p children="Hello" />
      const attribute =
        t.isJSXElement(node) && t.react.buildChildren(node).length === 0
          ? node.openingElement.attributes.find(isChildrenAttribute)
          : undefined;
      if (attribute) {
        const { value } = attribute;
        attribute.value = t.jsxExpressionContainer(
          translate(insertion.wrapper, [
            t.isJSXElement(value) || t.isJSXFragment(value)
              ? value
              : t.jsxExpressionContainer(lowerAttributeValue(value)),
          ])
        );
      } else {
        node.children = [translate(insertion.wrapper, node.children)];
      }
    }
  };
  traverse(source, {
    enter(path) {
      // Forgotten first: the wrapper holds this node, and is visited next
      if (written.get(path.node)?.around !== 'value') return;
      written.delete(path.node);
      const holder = path.parentPath;
      // A child in braces is wrapped braces and all: Hello <Var>{name}</Var>
      const child =
        holder?.isJSXExpressionContainer() &&
        (holder.parentPath.isJSXElement() || holder.parentPath.isJSXFragment())
          ? holder
          : undefined;
      (child ?? path).replaceWith(
        wrap(GT_COMPONENT_TYPES.GtInternalVar, [
          child?.node ?? t.jsxExpressionContainer(path.node as t.Expression),
        ])
      );
    },
    // On the way out, once what is inside has been wrapped
    JSXElement: { exit: wrapElement },
    JSXFragment: { exit: wrapElement },
  });

  // The imports the passes added, apart from the JSX runtime only the copy calls
  const imports = lowered.program.body.filter(
    (statement): statement is t.ImportDeclaration =>
      t.isImportDeclaration(statement) &&
      !statement.loc &&
      statement.source.value !== REACT_IMPORT_SOURCES.JSX_RUNTIME
  );
  source.program.body.unshift(...imports.map((node) => t.cloneNode(node)));
}

function wrap(
  name: string,
  children: t.JSXElement['children'],
  attributes: t.JSXAttribute[] = []
): t.JSXElement {
  return t.jsxElement(
    t.jsxOpeningElement(t.jsxIdentifier(name), attributes),
    t.jsxClosingElement(t.jsxIdentifier(name)),
    children
  );
}

function isKey(attribute: t.JSXAttribute | t.JSXSpreadAttribute): boolean {
  return (
    t.isJSXAttribute(attribute) &&
    t.isJSXIdentifier(attribute.name, { name: 'key' })
  );
}

function hashAttribute(hash: string): t.JSXAttribute {
  return t.jsxAttribute(t.jsxIdentifier('_hash'), t.stringLiteral(hash));
}

function splicedAttribute(placeholder: string, lazy: boolean): t.JSXAttribute {
  return t.jsxAttribute(
    t.jsxIdentifier('_spliced'),
    lazy
      ? t.jsxExpressionContainer(
          t.arrowFunctionExpression([], t.stringLiteral(placeholder))
        )
      : t.stringLiteral(placeholder)
  );
}

/** The `_hash` the injection pass added to a call: unlike a prop the file wrote, it has no place in the source. */
function injectedHash(call: t.CallExpression): string | undefined {
  return injectedString(call, '_hash');
}

/** The `_spliced` slot placeholder the injection pass added to a call. */
function injectedSpliced(
  call: t.CallExpression
): { placeholder: string; lazy: boolean } | undefined {
  const props = call.arguments[1];
  if (!t.isObjectExpression(props)) return undefined;
  const injected = props.properties.find(
    (prop): prop is t.ObjectProperty =>
      t.isObjectProperty(prop) &&
      !prop.loc &&
      objectPropertyMatchesName(prop, '_spliced')
  );
  if (!injected) return undefined;
  if (t.isStringLiteral(injected.value)) {
    return { placeholder: injected.value.value, lazy: false };
  }
  if (
    t.isArrowFunctionExpression(injected.value) &&
    t.isStringLiteral(injected.value.body)
  ) {
    return { placeholder: injected.value.body.value, lazy: true };
  }
  return undefined;
}

function injectedString(
  call: t.CallExpression,
  name: string
): string | undefined {
  const props = call.arguments[1];
  if (!t.isObjectExpression(props)) return undefined;
  const injected = props.properties.find(
    (prop): prop is t.ObjectProperty =>
      t.isObjectProperty(prop) &&
      !prop.loc &&
      objectPropertyMatchesName(prop, name)
  );
  return injected && t.isStringLiteral(injected.value)
    ? injected.value.value
    : undefined;
}

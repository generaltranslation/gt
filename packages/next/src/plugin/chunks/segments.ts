import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '@babel/parser';
import traverseModule, { type NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { createGtNextPluginDiagnostic } from '../../errors/diagnostics';

// Node's ESM loader exposes Babel's CommonJS default on the module object.
const traverse = (
  'default' in traverseModule ? traverseModule.default : traverseModule
) as typeof traverseModule;

const rootLayout = /^(?:src\/)?app\/layout$/;
const chunks = 'gt-next/experimental/chunks';
const providerSources = new Set([
  'gt-next',
  'gt-next/compat',
  'gt-react',
  'gt-react/compat',
]);

function unsupported(entry: string): never {
  throw new Error(
    createGtNextPluginDiagnostic({
      severity: 'Error',
      whatHappened: 'Could not verify the translation segment boundaries',
      details: entry,
      fix: 'Wrap the root layout children in GTProvider disableProviderStreaming and GTSegment id="HOISTED". Return each enrolled segment unconditionally with its literal entry ID',
    })
  );
}

function isEmpty(child: t.JSXElement['children'][number]) {
  if (t.isJSXText(child)) return !child.value.trim();
  return (
    t.isJSXExpressionContainer(child) &&
    t.isJSXEmptyExpression(child.expression)
  );
}

function isStaticHead(element: t.JSXElement) {
  if (
    !t.isJSXIdentifier(element.openingElement.name, { name: 'head' }) ||
    element.openingElement.attributes.length
  )
    return false;
  return element.children.every((child) => {
    if (isEmpty(child)) return true;
    if (!t.isJSXElement(child)) return false;
    const { name, attributes } = child.openingElement;
    return (
      t.isJSXIdentifier(name) &&
      ['meta', 'title', 'link', 'base'].includes(name.name) &&
      attributes.every(
        (attr) =>
          t.isJSXAttribute(attr) &&
          (!attr.value || t.isStringLiteral(attr.value))
      ) &&
      child.children.every((item) => t.isJSXText(item) || isEmpty(item))
    );
  });
}

function onlyChild(element: t.JSXElement) {
  const children = element.children.filter((child) => !isEmpty(child));
  const [first, second] = children;
  if (
    children.length === 2 &&
    t.isJSXIdentifier(element.openingElement.name, { name: 'html' }) &&
    t.isJSXElement(first) &&
    isStaticHead(first) &&
    t.isJSXElement(second) &&
    t.isJSXIdentifier(second.openingElement.name, { name: 'body' })
  )
    return second;
  return children.length === 1 && t.isJSXElement(first) ? first : undefined;
}

function attribute(element: t.JSXElement, name: string) {
  const attributes = element.openingElement.attributes;
  if (attributes.some((attr) => t.isJSXSpreadAttribute(attr))) return;
  const matching = attributes.filter(
    (attr) => t.isJSXAttribute(attr) && t.isJSXIdentifier(attr.name, { name })
  );
  const [attr] = matching;
  if (matching.length === 1 && t.isJSXAttribute(attr)) return attr.value;
}

function layoutReferences(
  props: t.ObjectPattern,
  component: NodePath,
  references: Map<t.Node, string>
) {
  const names = new Set<string>();
  let simpleSlots = true;
  for (const prop of props.properties) {
    if (t.isRestElement(prop) && t.isIdentifier(prop.argument)) {
      simpleSlots = false;
      continue;
    }
    if (!t.isObjectProperty(prop) || prop.computed) return;
    const name = t.isIdentifier(prop.key)
      ? prop.key.name
      : t.isStringLiteral(prop.key)
        ? prop.key.value
        : undefined;
    if (name === undefined || names.has(name)) return;
    names.add(name);
    if (!t.isIdentifier(prop.key) || !t.isIdentifier(prop.value, { name }))
      simpleSlots = false;
  }
  for (const name of names) {
    // Rest and renamed props obscure slot names but leave the children binding intact.
    if (!simpleSlots && name !== 'children') continue;
    const binding = component.scope.getBinding(name);
    const [ref] = binding?.referencePaths ?? [];
    if (binding?.constant && binding.references === 1 && ref)
      references.set(ref.node, name);
  }
}

// A second provider can replace the segment snapshot, including through a
// local alias or a shell defined elsewhere in this module.
function importsProvider(node: t.Statement) {
  return (
    t.isImportDeclaration(node) &&
    node.importKind !== 'type' &&
    providerSources.has(node.source.value) &&
    node.specifiers.some(
      (specifier) =>
        t.isImportNamespaceSpecifier(specifier) ||
        (t.isImportSpecifier(specifier) &&
          specifier.importKind !== 'type' &&
          (t.isIdentifier(specifier.imported, { name: 'GTProvider' }) ||
            t.isStringLiteral(specifier.imported, { value: 'GTProvider' })))
    )
  );
}

// Props, callbacks and expressions can send children outside the segment.
function wrapsChildren(
  element: t.JSXElement | t.JSXFragment,
  references: ReadonlyMap<t.Node, string>
): boolean {
  return element.children.some((child) => {
    if (t.isJSXElement(child) || t.isJSXFragment(child))
      return wrapsChildren(child, references);
    return (
      t.isJSXExpressionContainer(child) &&
      references.get(child.expression) === 'children'
    );
  });
}

function returnedElement(
  path: NodePath<t.ExportDefaultDeclaration>,
  entry: string,
  references: Map<t.Node, string>
) {
  const component = path.get('declaration');
  if (
    !component.isFunctionDeclaration() &&
    !component.isArrowFunctionExpression()
  )
    return;
  if (entry.endsWith('/layout')) {
    const [props] = component.node.params;
    if (
      !t.isObjectPattern(props) ||
      !props.properties.some(
        (prop) =>
          t.isObjectProperty(prop) &&
          !prop.computed &&
          t.isIdentifier(prop.key, { name: 'children' }) &&
          t.isIdentifier(prop.value, { name: 'children' })
      )
    )
      return;
    const children = component.scope.getBinding('children');
    if (!children?.constant || children.references !== 1) return;
    if (component.node.params.length === 1)
      layoutReferences(props, component, references);
  }
  const body = component.node.body;
  if (t.isJSXElement(body)) return body;
  if (!t.isBlockStatement(body)) return;
  const last = body.body.at(-1);
  if (!t.isReturnStatement(last) || !t.isJSXElement(last.argument)) return;
  component.traverse({
    Function(inner) {
      inner.skip();
    },
    ReturnStatement(statement) {
      if (statement.node !== last) unsupported(entry);
    },
  });
  return last.argument;
}

function inspectEntry(
  source: string,
  entry: string,
  extension: string,
  slots: Set<string>
) {
  const root = rootLayout.test(entry);
  let ast;
  try {
    ast = parse(source, {
      sourceType: 'module',
      plugins: [
        'typescript',
        'decorators-legacy',
        'decoratorAutoAccessors',
        ...(extension === 'ts' ? [] : ['jsx' as const]),
      ],
    });
  } catch {
    unsupported(entry);
  }
  if (
    !root &&
    !ast.program.body.some(
      (node) => t.isImportDeclaration(node) && node.source.value === chunks
    )
  )
    return false;
  const boundaries = new Set<t.JSXElement>();
  const providers = new Set<t.JSXElement>();
  const references = new Map<t.Node, string>();
  // TypeScript cannot see the assignment inside the Babel visitor.
  let indirectProps = false as boolean;
  let loadsProvider = ast.program.body.some(importsProvider);
  let returned: t.JSXElement | undefined;
  traverse(ast, {
    ExportDefaultDeclaration(path) {
      returned = returnedElement(path, entry, references);
    },
    // arguments[0] and direct eval can read a second copy without referencing the destructured binding.
    ReferencedIdentifier({ node }) {
      if (node.name === 'arguments' || node.name === 'eval')
        indirectProps = true;
    },
    CallExpression({ node }) {
      if (
        !t.isIdentifier(node.callee, { name: 'require' }) &&
        !t.isImport(node.callee)
      )
        return;
      const [source] = node.arguments;
      if (t.isStringLiteral(source) && providerSources.has(source.value))
        loadsProvider = true;
      if (
        t.isTemplateLiteral(source) &&
        !source.expressions.length &&
        providerSources.has(source.quasis[0]?.value.cooked ?? '')
      )
        loadsProvider = true;
    },
    JSXElement(path) {
      const name = path.get('openingElement').get('name');
      if (name.referencesImport(chunks, 'GTSegment')) boundaries.add(path.node);
      if (name.referencesImport('gt-next', 'GTProvider'))
        providers.add(path.node);
    },
  });
  if (!returned) unsupported(entry);
  let wrapper: t.JSXElement | undefined = returned;
  if (root) {
    while (wrapper && !providers.has(wrapper)) wrapper = onlyChild(wrapper);
    if (!wrapper || providers.size !== 1) unsupported(entry);
    const disabled = attribute(wrapper, 'disableProviderStreaming');
    if (
      disabled !== null &&
      !(
        t.isJSXExpressionContainer(disabled) &&
        t.isBooleanLiteral(disabled.expression, { value: true })
      )
    )
      unsupported(entry);
    wrapper = onlyChild(wrapper);
    if (
      !wrapper ||
      !boundaries.delete(wrapper) ||
      !t.isStringLiteral(attribute(wrapper, 'id'), { value: 'HOISTED' })
    )
      unsupported(entry);
    if (boundaries.size) wrapper = onlyChild(wrapper);
  }
  if (!wrapper) unsupported(entry);
  const enrolled = boundaries.delete(wrapper);
  if (
    (!root && !enrolled) ||
    boundaries.size ||
    (enrolled && !t.isStringLiteral(attribute(wrapper, 'id'), { value: entry }))
  )
    unsupported(entry);
  if (
    entry.endsWith('/layout') &&
    !wrapper.children.some(
      (child) =>
        t.isJSXExpressionContainer(child) &&
        t.isIdentifier(child.expression, { name: 'children' })
    ) &&
    (root ||
      indirectProps ||
      loadsProvider ||
      !wrapsChildren(wrapper, references))
  )
    unsupported(entry);
  if (enrolled && !indirectProps) {
    for (const child of wrapper.children) {
      if (!t.isJSXExpressionContainer(child)) continue;
      const name = references.get(child.expression);
      if (name && name !== 'children') slots.add(name);
    }
  }
  return enrolled;
}

export function discoverSegments(
  project: string,
  sourceFiles: string[],
  pageExtensions: string[] | undefined
) {
  if (pageExtensions?.some((extension) => !/^[jt]sx?$/.test(extension)))
    unsupported('pageExtensions');
  const segments = new Set<string>();
  const entries = new Set<string>();
  const hosts = new Map<string, Set<string>>();
  let root = false;
  for (const file of sourceFiles) {
    if (
      !/^(?:src\/)?app\/(?:.*\/)?(?:layout|page|loading|error)\.[jt]sx?$/.test(
        file
      )
    )
      continue;
    const dot = file.lastIndexOf('.');
    const extension = file.slice(dot + 1);
    if (pageExtensions && !pageExtensions.includes(extension)) continue;
    const entry = file.slice(0, dot);
    const fallback = /\/(loading|error)$/.test(entry);
    if (fallback && !entry.includes('/@')) continue;
    if (entries.has(entry)) unsupported(entry);
    entries.add(entry);
    if (fallback) continue;
    if (rootLayout.test(entry)) {
      if (root) unsupported(entry);
      root = true;
    }
    const slots = new Set<string>();
    if (entry.endsWith('/layout')) hosts.set(entry, slots);
    if (
      inspectEntry(
        readFileSync(join(project, file), 'utf8'),
        entry,
        extension,
        slots
      )
    )
      segments.add(entry);
  }
  if (!root) unsupported('app/layout or src/app/layout');
  return { segments, hosts, entries };
}

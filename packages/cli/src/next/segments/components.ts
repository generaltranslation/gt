import traverseModule, { type Binding, type NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  INTERNAL_TRANSLATION_COMPONENT,
  TRANSLATION_COMPONENT,
} from '../../react/jsx/utils/constants.js';
import { getPathsAndAliases } from '../../react/jsx/utils/getPathsAndAliases.js';
import { handleChildrenWhitespace } from '../../react/jsx/utils/jsxParsing/handleChildrenWhitespace.js';
import { isGtNamespace } from '../../react/jsx/utils/jsxParsing/resolveJsxTag.js';
import {
  GT_LIBRARIES_UPSTREAM,
  isGTImportSource,
  Libraries,
} from '../../types/libraries.js';
import { routeId } from './route.js';

const traverse = traverseModule.default || traverseModule;
const packages = GT_LIBRARIES_UPSTREAM[Libraries.GT_NEXT];
const components = [TRANSLATION_COMPONENT, INTERNAL_TRANSLATION_COMPONENT];

function name(node: t.Identifier | t.JSXIdentifier | t.StringLiteral) {
  return t.isStringLiteral(node) ? node.value : node.name;
}

function staticChild(ref: NodePath) {
  const parent = ref.parentPath;
  if (parent?.isJSXOpeningElement() && parent.parentPath.isJSXElement()) {
    const children = parent.parentPath.node.children;
    if (children.length !== 1) return;
    const [child] = children;
    if (t.isJSXText(child)) {
      const label = handleChildrenWhitespace(child.value);
      if (typeof label === 'string') return { label };
    }
    if (
      t.isJSXExpressionContainer(child) &&
      t.isStringLiteral(child.expression)
    )
      return { label: child.expression.value };
  }
  if (!parent?.isCallExpression() || parent.node.arguments[0] !== ref.node)
    return;
  const { callee, arguments: args } = parent.node;
  const [, props, child] = args;
  // React.createElement takes children after props, but jsx takes a key there.
  if (
    args.length >= 3 &&
    (t.isIdentifier(callee, { name: 'createElement' }) ||
      (t.isMemberExpression(callee) &&
        t.isIdentifier(callee.property, { name: 'createElement' })))
  ) {
    return args.length === 3 && t.isStringLiteral(child)
      ? { label: child.value }
      : undefined;
  }
  if (!t.isObjectExpression(props)) return;
  let content: t.Node | undefined;
  let hash: t.Node | undefined;
  for (const prop of props.properties) {
    if (!t.isObjectProperty(prop) || prop.computed) return;
    if (!(t.isIdentifier(prop.key) || t.isStringLiteral(prop.key))) continue;
    const key = name(prop.key);
    if (key === 'children') content = prop.value;
    if (key === '_hash') hash = prop.value;
  }
  if (hash) return t.isStringLiteral(hash) ? { hash: hash.value } : undefined;
  if (t.isStringLiteral(content)) return { label: content.value };
}

export type ForwardedComponent = { source: string; imported: string };

/** The CLI follows JSX syntax at a direct GT import, but a workspace can export compiled JSX or forward T. */
export function componentReferences(
  ast: t.File,
  file: string,
  forward?: ForwardedComponent
) {
  const labels: string[] = [];
  const hashes: string[] = [];
  const exports = new Set<string>();
  const names = forward ? [forward.imported] : components;
  const matches = (source: string) =>
    forward ? source === forward.source : isGTImportSource(source, packages);
  function unsupported(node: t.Node): never {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt',
        severity: 'Error',
        whatHappened: `Cannot trace the translation component in ${routeId(file)} at line ${node.loc?.start.line}`,
        fix: 'Import T directly from gt-next and expose the original JSX, or disable experimentalSplitTranslations',
      })
    );
  }
  function inspect(binding: Binding | undefined, namespace = false) {
    if (!binding) return;
    for (let ref of binding.referencePaths) {
      if (namespace) {
        const member = ref.parentPath;
        if (!member?.isJSXMemberExpression() && !member?.isMemberExpression())
          continue;
        const key = member.node.property;
        if (
          member.isMemberExpression() &&
          member.node.computed &&
          !t.isStringLiteral(key)
        )
          unsupported(member.node);
        if (
          !t.isIdentifier(key) &&
          !t.isJSXIdentifier(key) &&
          !t.isStringLiteral(key)
        )
          continue;
        if (!names.includes(name(key))) continue;
        ref = member;
      }
      const parent = ref.parentPath;
      if (parent?.isExportSpecifier()) {
        if (
          parent.node.exportKind !== 'type' &&
          (!parent.parentPath.isExportNamedDeclaration() ||
            parent.parentPath.node.exportKind !== 'type')
        )
          exports.add(name(parent.node.exported));
        continue;
      }
      if (parent?.isExportDefaultDeclaration()) {
        exports.add('default');
        continue;
      }
      if (
        parent?.isJSXClosingElement() ||
        (!forward && parent?.isJSXOpeningElement()) ||
        ref.findParent((p) => p.isTSType())
      )
        continue;
      const child = staticChild(ref);
      if (!child) unsupported(ref.node);
      if (child.hash !== undefined) hashes.push(child.hash);
      else labels.push(child.label);
    }
  }
  for (const stmt of ast.program.body) {
    if (
      t.isExportAllDeclaration(stmt) &&
      stmt.exportKind !== 'type' &&
      matches(stmt.source.value)
    ) {
      for (const key of names) if (key !== 'default') exports.add(key);
    }
    if (
      t.isExportNamedDeclaration(stmt) &&
      stmt.exportKind !== 'type' &&
      stmt.source &&
      matches(stmt.source.value)
    ) {
      for (const spec of stmt.specifiers) {
        if (t.isExportNamespaceSpecifier(spec)) unsupported(spec);
        if (
          t.isExportSpecifier(spec) &&
          spec.exportKind !== 'type' &&
          names.includes(spec.local.name)
        )
          exports.add(name(spec.exported));
      }
    }
  }
  if (!forward) {
    for (const { path, localName } of getPathsAndAliases(ast, packages)
      .translationComponentPaths) {
      const binding = path.scope.getBinding(localName);
      inspect(binding, isGtNamespace(binding));
    }
  } else {
    traverse(ast, {
      ImportExpression({ node }) {
        if (t.isStringLiteral(node.source, { value: forward.source }))
          unsupported(node);
      },
      CallExpression({ node }) {
        if (
          (t.isImport(node.callee) ||
            t.isIdentifier(node.callee, { name: 'require' })) &&
          t.isStringLiteral(node.arguments[0], { value: forward.source })
        )
          unsupported(node);
      },
      ImportDeclaration(path) {
        if (!matches(path.node.source.value) || path.node.importKind === 'type')
          return;
        for (const spec of path.node.specifiers) {
          if (
            t.isImportSpecifier(spec) &&
            (spec.importKind === 'type' || !names.includes(name(spec.imported)))
          )
            continue;
          if (
            t.isImportDefaultSpecifier(spec) &&
            forward.imported !== 'default'
          )
            continue;
          inspect(
            path.scope.getBinding(spec.local.name),
            t.isImportNamespaceSpecifier(spec)
          );
        }
      },
    });
  }
  return { labels, hashes, exports };
}

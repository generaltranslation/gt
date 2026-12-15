import traverseModule, {
  type Binding,
  type NodePath,
  type Scope,
} from '@babel/traverse';
import * as t from '@babel/types';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  INTERNAL_TRANSLATION_COMPONENT,
  TRANSLATION_COMPONENT,
} from '../../react/jsx/utils/constants.js';
import { handleChildrenWhitespace } from '../../react/jsx/utils/jsxParsing/handleChildrenWhitespace.js';
import { resolveJsxTag } from '../../react/jsx/utils/jsxParsing/resolveJsxTag.js';
import { Libraries } from '../../types/libraries.js';
import {
  importedValue,
  isNamespaceWrapper,
  literalSpecifier,
} from './imports.js';
import { routeId } from './route.js';

const traverse = traverseModule.default || traverseModule;
const components = [TRANSLATION_COMPONENT, INTERNAL_TRANSLATION_COMPONENT];
// Subpaths such as gt-next/link support default imports and cannot supply T.
const componentSources = new Set<string>([
  Libraries.GT_NEXT,
  Libraries.GT_REACT,
  `${Libraries.GT_REACT}/testing`,
  `${Libraries.GT_REACT_CORE}/components`,
  `${Libraries.GT_REACT_CORE}/components-rsc`,
]);

export function isComponentSource(source: string) {
  return componentSources.has(source);
}

function name(node: t.Identifier | t.JSXIdentifier | t.StringLiteral) {
  return t.isStringLiteral(node) ? node.value : node.name;
}

function isExportsObject(node: t.Node, scope: Scope) {
  if (t.isIdentifier(node, { name: 'exports' }))
    return !scope.getBinding('exports');
  return (
    (t.isMemberExpression(node) || t.isOptionalMemberExpression(node)) &&
    t.isIdentifier(node.object, { name: 'module' }) &&
    !scope.getBinding('module') &&
    (node.computed
      ? t.isStringLiteral(node.property, { value: 'exports' })
      : t.isIdentifier(node.property, { name: 'exports' }))
  );
}

/** TypeScript emits live re-exports as getters and exported constants as assignments. */
function commonJSExport(ref: NodePath) {
  const parent = ref.parentPath;
  if (
    parent?.isAssignmentExpression({ operator: '=' }) &&
    parent.node.right === ref.node
  ) {
    const { left } = parent.node;
    if (
      t.isMemberExpression(left) &&
      isExportsObject(left.object, parent.scope) &&
      parent.parentPath.isExpressionStatement()
    ) {
      if (!left.computed && t.isIdentifier(left.property))
        return left.property.name;
      if (t.isStringLiteral(left.property)) return left.property.value;
    }
    return;
  }

  if (!parent?.isReturnStatement() && !parent?.isArrowFunctionExpression())
    return;
  const call = ref.findParent((p) => p.isCallExpression());
  if (
    !call?.isCallExpression() ||
    !call.parentPath.isExpressionStatement() ||
    !t.matchesPattern(call.node.callee, 'Object.defineProperty') ||
    call.scope.getBinding('Object')
  )
    return;
  const [target, key, descriptor] = call.node.arguments;
  if (
    !target ||
    !isExportsObject(target, call.scope) ||
    !t.isStringLiteral(key) ||
    !t.isObjectExpression(descriptor)
  )
    return;
  let getter: t.Node | undefined;
  for (const prop of descriptor.properties) {
    if (t.isSpreadElement(prop) || prop.computed) return;
    if (
      !t.isIdentifier(prop.key, { name: 'get' }) &&
      !t.isStringLiteral(prop.key, { value: 'get' })
    )
      continue;
    if (getter || (t.isObjectMethod(prop) && prop.kind !== 'method')) return;
    getter = t.isObjectMethod(prop) ? prop : prop.value;
  }
  if (
    !t.isFunction(getter) ||
    getter.params.length ||
    getter.async ||
    getter.generator
  )
    return;
  const body = getter.body;
  if (body === ref.node) return key.value;
  if (
    t.isBlockStatement(body) &&
    body.body.length === 1 &&
    t.isReturnStatement(body.body[0]) &&
    body.body[0].argument === ref.node
  )
    return key.value;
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
  const commonJSExports = new Set<string>();
  const names = forward ? [forward.imported] : components;
  const matches = (source: string) =>
    forward ? source === forward.source : isComponentSource(source);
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
  type Kind = 'namespace' | 'component';
  const seen = new Set<Binding>();

  function key(node: t.Node, computed: boolean) {
    if (t.isStringLiteral(node)) return node.value;
    if (!computed && (t.isIdentifier(node) || t.isJSXIdentifier(node)))
      return node.name;
    return unsupported(node);
  }

  function bind(scope: Scope, id: t.Node, kind: Kind) {
    if (t.isAssignmentPattern(id)) return bind(scope, id.left, kind);
    if (kind === 'namespace' && t.isObjectPattern(id)) {
      for (const property of id.properties) {
        if (t.isRestElement(property))
          bind(scope, property.argument, 'namespace');
        else if (names.includes(key(property.key, property.computed)))
          bind(scope, property.value, 'component');
      }
      return;
    }
    if (!t.isIdentifier(id)) unsupported(id);
    const binding = scope.getBinding(id.name);
    if (!binding || binding.constantViolations.length) unsupported(id);
    if (seen.has(binding)) return;
    seen.add(binding);
    for (const ref of binding.referencePaths) {
      // Babel counts the enclosing export declaration as a use of each declared binding.
      if (kind === 'component' && ref.isExportNamedDeclaration())
        exports.add(id.name);
      else follow(ref, kind);
    }
  }

  function follow(ref: NodePath, kind: Kind): void {
    const parent = ref.parentPath;
    if (
      !parent ||
      parent.isJSXClosingElement() ||
      ref.findParent((p) => p.isTSType())
    )
      return;
    if (parent.isVariableDeclarator() && parent.node.init === ref.node)
      return bind(parent.scope, parent.node.id, kind);
    if (
      parent.isTSAsExpression() ||
      parent.isTSNonNullExpression() ||
      parent.isTSSatisfiesExpression() ||
      parent.isAwaitExpression()
    )
      return follow(parent, kind);

    if (kind === 'namespace') {
      if (
        parent.isJSXMemberExpression() ||
        parent.isMemberExpression() ||
        parent.isOptionalMemberExpression()
      ) {
        const member = parent.node;
        if (member.object !== ref.node) unsupported(member);
        const selected = key(
          member.property,
          !t.isJSXMemberExpression(member) && member.computed
        );
        if (names.includes(selected)) follow(parent, 'component');
        return;
      }
      if (
        parent.isCallExpression() &&
        parent.node.arguments[0] === ref.node &&
        isNamespaceWrapper(parent.node.callee)
      )
        return follow(parent, 'namespace');
      // TypeScript lowers import() to Promise.resolve().then(() => __importStar(require(...))).
      const deferred = callbackConsumer(ref);
      if (deferred && isDeferredImport(deferred))
        return dynamicImport(deferred);
      if (parent.isExpressionStatement()) return;
      unsupported(ref.node);
    }

    if (parent.isExportSpecifier()) {
      if (
        parent.node.exportKind !== 'type' &&
        (!parent.parentPath.isExportNamedDeclaration() ||
          parent.parentPath.node.exportKind !== 'type')
      )
        exports.add(name(parent.node.exported));
      return;
    }
    if (parent.isExportDefaultDeclaration()) {
      exports.add('default');
      return;
    }
    const exported = commonJSExport(ref);
    if (exported !== undefined) {
      commonJSExports.add(exported);
      exports.add(exported);
      return;
    }
    if (
      !forward &&
      parent.isJSXOpeningElement() &&
      resolveJsxTag(parent, parent.node.name, {})
    )
      return;
    const child = staticChild(ref);
    if (!child) unsupported(ref.node);
    if (child.hash !== undefined) hashes.push(child.hash);
    else labels.push(child.label);
  }

  function dynamicImport(path: NodePath) {
    const member = path.parentPath;
    if (member?.isAwaitExpression() || member?.isExpressionStatement())
      return follow(path, 'namespace');
    const loader = callbackConsumer(path);
    if (
      loader &&
      !names.includes('default') &&
      loadsDefaultExport(loader.get('callee'))
    )
      return;
    // Only the selected export matters in dynamic(() => import('./ui').then(m => m.Card)).
    if (
      member?.isMemberExpression() &&
      key(member.node.property, member.node.computed) === 'then'
    ) {
      const call = member.parentPath;
      if (call.isCallExpression() && call.node.callee === member.node) {
        const callback = call.get('arguments')[0]?.resolve();
        if (callback?.isFunction()) {
          const param = callback.node.params[0];
          if (param) bind(callback.scope, param, 'namespace');
          return;
        }
      }
    }
    unsupported(path.node);
  }

  traverse(ast, {
    ImportDeclaration(path) {
      if (!matches(path.node.source.value) || path.node.importKind === 'type')
        return;
      for (const spec of path.node.specifiers) {
        if (t.isImportNamespaceSpecifier(spec))
          bind(path.scope, spec.local, 'namespace');
        else if (
          t.isImportDefaultSpecifier(spec)
            ? names.includes('default')
            : spec.importKind !== 'type' && names.includes(name(spec.imported))
        )
          bind(path.scope, spec.local, 'component');
      }
    },
    ExportAllDeclaration({ node }) {
      if (node.exportKind !== 'type' && matches(node.source.value))
        for (const key of names) if (key !== 'default') exports.add(key);
    },
    ExportNamedDeclaration({ node }) {
      if (
        !node.source ||
        node.exportKind === 'type' ||
        !matches(node.source.value)
      )
        return;
      for (const spec of node.specifiers) {
        if (t.isExportNamespaceSpecifier(spec)) unsupported(spec);
        if (
          t.isExportSpecifier(spec) &&
          spec.exportKind !== 'type' &&
          names.includes(spec.local.name)
        )
          exports.add(name(spec.exported));
      }
    },
    ImportExpression(path) {
      if (matches(literalSpecifier(path.node.source))) dynamicImport(path);
    },
    CallExpression(path) {
      const { callee, arguments: args } = path.node;
      if (t.isImport(callee)) {
        if (matches(literalSpecifier(args[0]))) dynamicImport(path);
      } else if (
        t.isIdentifier(callee, { name: 'require' }) &&
        !path.scope.getBinding('require') &&
        matches(literalSpecifier(args[0]))
      )
        follow(path, 'namespace');
    },
  });
  if (commonJSExports.size) {
    const reads = new Map<string, NodePath[]>();
    function indexRead(
      path: NodePath<t.MemberExpression | t.OptionalMemberExpression>
    ) {
      const { object, property, computed } = path.node;
      if (!path.isReferenced() || !isExportsObject(object, path.scope)) return;
      const exported = key(property, computed);
      const refs = reads.get(exported);
      if (refs) refs.push(path);
      else reads.set(exported, [path]);
    }
    traverse(ast, {
      MemberExpression: indexRead,
      OptionalMemberExpression: indexRead,
    });
    // Iterating the Set also visits newly discovered aliases, each exactly once.
    for (const exported of commonJSExports) {
      for (const ref of reads.get(exported) ?? []) follow(ref, 'component');
    }
  }
  return { labels, hashes, exports };
}

function callbackConsumer(value: NodePath) {
  const parent = value.parentPath;
  const callback = parent?.isReturnStatement()
    ? parent.getFunctionParent()
    : parent;
  if (
    !callback?.isArrowFunctionExpression() &&
    !callback?.isFunctionExpression()
  )
    return;
  const call = callback.parentPath;
  if (call.isCallExpression() && call.node.arguments[0] === callback.node)
    return call;
}

function isDeferredImport(call: NodePath<t.CallExpression>) {
  const { callee } = call.node;
  return (
    t.isMemberExpression(callee) &&
    !callee.computed &&
    t.isIdentifier(callee.property, { name: 'then' }) &&
    t.isCallExpression(callee.object) &&
    callee.object.arguments.length === 0 &&
    t.matchesPattern(callee.object.callee, 'Promise.resolve') &&
    !call.scope.getBinding('Promise')
  );
}

function loadsDefaultExport(callee: NodePath) {
  const loader = importedValue(callee);
  return (
    (loader?.source === 'next/dynamic' && loader.name === 'default') ||
    (loader?.source === 'react' && loader.name === 'lazy')
  );
}

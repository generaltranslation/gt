import type { NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { TRANSLATION_COMPONENT } from '../../react/jsx/utils/constants.js';
import type { getPathsAndAliases } from '../../react/jsx/utils/getPathsAndAliases.js';
import { isGtNamespace } from '../../react/jsx/utils/jsxParsing/resolveJsxTag.js';
import { getImportedName } from '../../react/jsx/utils/stringParsing/extractMessageTrees/imports.js';
import type { Diagnostic } from './types.js';

function factory(call: NodePath<t.CallExpression>) {
  const callee = call.node.callee;
  const fn =
    t.isSequenceExpression(callee) &&
    callee.expressions.length === 2 &&
    t.isNumericLiteral(callee.expressions[0], { value: 0 })
      ? callee.expressions[1]
      : callee;
  const id = t.isMemberExpression(fn) ? fn.object : fn;
  if (!t.isIdentifier(id)) return;
  const binding = call.scope.getBinding(id.name);
  if (!binding || binding.constantViolations.length) return;
  const { path } = binding;
  const member =
    t.isMemberExpression(fn) && !fn.computed && t.isIdentifier(fn.property)
      ? fn.property.name
      : undefined;
  if (path.parentPath?.isImportDeclaration()) {
    if (path.isImportSpecifier() && fn === id)
      return [path.parentPath.node.source.value, getImportedName(path.node)];
    if (path.isImportNamespaceSpecifier() || path.isImportDefaultSpecifier())
      return [path.parentPath.node.source.value, member];
  }
  if (!path.isVariableDeclarator() || path.scope.hasBinding('require')) return;
  const { init } = path.node;
  if (
    !t.isCallExpression(init) ||
    !t.isIdentifier(init.callee, { name: 'require' }) ||
    init.arguments.length !== 1
  )
    return;
  const [source] = init.arguments;
  if (!t.isStringLiteral(source)) return;
  if (t.isIdentifier(path.node.id)) return [source.value, member];
  if (fn === id && t.isObjectPattern(path.node.id)) {
    for (const prop of path.node.id.properties) {
      if (
        t.isObjectProperty(prop) &&
        !prop.computed &&
        t.isIdentifier(prop.key) &&
        prop.value === binding.identifier
      )
        return [source.value, prop.key.name];
    }
  }
}

function literalChild(call: NodePath<t.CallExpression>) {
  const [source, name] = factory(call) ?? [];
  const args = call.node.arguments;
  const [, props, child] = args;
  if (
    source === 'react' &&
    name === 'createElement' &&
    args.length === 3 &&
    t.isNullLiteral(props) &&
    t.isStringLiteral(child)
  )
    return child;
  if (
    source !== 'react/jsx-runtime' ||
    name !== 'jsx' ||
    args.length !== 2 ||
    !t.isObjectExpression(props) ||
    props.properties.length !== 1
  )
    return;
  const [prop] = props.properties;
  if (
    t.isObjectProperty(prop) &&
    !prop.computed &&
    (t.isIdentifier(prop.key, { name: 'children' }) ||
      t.isStringLiteral(prop.key, { value: 'children' })) &&
    t.isStringLiteral(prop.value)
  )
    return prop.value;
}

/** Restore literal factory calls in the analysis AST only, keeping the original call's offsets. */
export function restoreCompiledJsx(
  components: ReturnType<
    typeof getPathsAndAliases
  >['translationComponentPaths'],
  diagnostics: Diagnostic[]
) {
  let changed = false;
  for (const { path, localName } of components) {
    const binding = path.scope.getBinding(localName);
    if (!binding) continue;
    const namespace = isGtNamespace(binding);
    for (const ref of binding.referencePaths) {
      const parent = ref.parentPath;
      if (
        !parent ||
        parent.isTSTypeQuery() ||
        parent.isExportSpecifier() ||
        parent.isJSXOpeningElement() ||
        parent.isJSXClosingElement() ||
        parent.isJSXMemberExpression()
      )
        continue;
      if (
        namespace &&
        (!parent.isMemberExpression() ||
          parent.node.computed ||
          !t.isIdentifier(parent.node.property, {
            name: TRANSLATION_COMPONENT,
          }))
      )
        continue;
      const component = namespace ? parent : ref;
      const call = component.parentPath;
      if (
        !binding.constantViolations.length &&
        call?.isCallExpression() &&
        call.node.arguments[0] === component.node &&
        (namespace || !/^[a-z]/.test(localName))
      ) {
        const child = literalChild(call);
        if (child?.value) {
          const name = namespace
            ? t.jsxMemberExpression(
                t.jsxIdentifier(localName),
                t.jsxIdentifier(TRANSLATION_COMPONENT)
              )
            : t.jsxIdentifier(localName);
          const element = t.jsxElement(
            t.jsxOpeningElement(name, []),
            t.jsxClosingElement(t.cloneNode(name)),
            [t.jsxExpressionContainer(child)]
          );
          const { start, end, loc } = call.node;
          call.replaceWith(Object.assign(element, { start, end, loc }));
          changed = true;
          continue;
        }
      }
      diagnostics.push({
        code: 'unresolved-reader',
        message: createDiagnosticMessage({
          whatHappened:
            'Could not determine the content passed to the translation component',
        }),
        start: ref.node.start ?? undefined,
        end: ref.node.end ?? undefined,
      });
    }
  }
  return changed;
}

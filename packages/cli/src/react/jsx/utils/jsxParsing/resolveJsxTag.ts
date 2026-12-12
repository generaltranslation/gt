import { Binding, NodePath, Scope } from '@babel/traverse';
import * as t from '@babel/types';
import { GT_LIBRARIES, isGTImportSource } from '../../../../types/libraries.js';
import {
  GT_TRANSLATION_FUNCS,
  INTERNAL_TRANSLATION_COMPONENT,
  INTERNAL_VAR_COMPONENT,
} from '../constants.js';

function isGtRequireCall(
  node: t.Node | null | undefined,
  scope: Scope
): node is t.CallExpression {
  if (!node || !t.isCallExpression(node)) return false;
  if (!t.isIdentifier(node.callee, { name: 'require' })) return false;
  if (scope.getBinding('require')) return false;
  const [source] = node.arguments;
  return (
    node.arguments.length === 1 &&
    t.isStringLiteral(source) &&
    isGTImportSource(source.value, GT_LIBRARIES)
  );
}

export function resolveGtExportFromBinding(
  binding: Binding,
  typeName: string
): string | undefined {
  const bindingPath = binding.path;
  if (bindingPath.isImportSpecifier()) {
    const { imported } = bindingPath.node;
    const importedName = t.isIdentifier(imported)
      ? imported.name
      : imported.value;
    const declaration = bindingPath.parentPath;
    if (
      declaration.isImportDeclaration() &&
      isGTImportSource(declaration.node.source.value, GT_LIBRARIES) &&
      GT_TRANSLATION_FUNCS.includes(importedName)
    ) {
      return importedName;
    }
    return undefined;
  }

  if (!bindingPath.isVariableDeclarator()) return undefined;
  const { id, init } = bindingPath.node;
  if (t.isObjectPattern(id) && isGtRequireCall(init, bindingPath.scope)) {
    for (const property of id.properties) {
      if (
        t.isObjectProperty(property) &&
        !property.computed &&
        t.isIdentifier(property.key) &&
        t.isIdentifier(property.value) &&
        property.value.name === typeName &&
        GT_TRANSLATION_FUNCS.includes(property.key.name)
      ) {
        return property.key.name;
      }
    }
    return undefined;
  }

  if (!t.isIdentifier(id) || !t.isMemberExpression(init)) return undefined;
  if (
    init.computed ||
    !t.isIdentifier(init.property) ||
    !GT_TRANSLATION_FUNCS.includes(init.property.name) ||
    !isGtRequireCall(init.object, bindingPath.scope)
  ) {
    return undefined;
  }
  return init.property.name;
}

export function isGtNamespace(binding: Binding | undefined): boolean {
  if (!binding?.constant) return false;
  const namespace = binding.path;
  if (namespace.isVariableDeclarator()) {
    return (
      t.isIdentifier(namespace.node.id) &&
      isGtRequireCall(namespace.node.init, namespace.scope)
    );
  }
  if (!namespace.isImportNamespaceSpecifier()) return false;
  const declaration = namespace.parentPath;
  return (
    declaration.isImportDeclaration() &&
    declaration.node.importKind !== 'type' &&
    isGTImportSource(declaration.node.source.value, GT_LIBRARIES)
  );
}

export function resolveJsxTag(
  path: NodePath,
  name: t.JSXOpeningElement['name'],
  importAliases: Record<string, string>
): string | undefined {
  if (t.isJSXMemberExpression(name) && t.isJSXIdentifier(name.object)) {
    return GT_TRANSLATION_FUNCS.includes(name.property.name) &&
      isGtNamespace(path.scope.getBinding(name.object.name))
      ? name.property.name
      : undefined;
  }
  if (
    !t.isJSXIdentifier(name) ||
    /^[a-z]/.test(name.name) ||
    name.name.includes('-')
  )
    return undefined;
  const typeName = name.name;
  const binding = path.scope.getBinding(typeName);
  if (!binding) {
    // Cross-file Derive extraction can see injected tags before Babel registers their imports.
    const canonical = importAliases[typeName];
    return canonical === INTERNAL_TRANSLATION_COMPONENT ||
      canonical === INTERNAL_VAR_COMPONENT
      ? canonical
      : undefined;
  }
  if (
    binding.constantViolations.some(
      (violation) =>
        violation.getFunctionParent() !== path.getFunctionParent() ||
        binding.path.getFunctionParent() !== path.getFunctionParent() ||
        Boolean(
          path.findParent(
            (parent) =>
              parent.isLoop() &&
              Boolean(
                violation.findParent((ancestor) => ancestor === parent)
              ) &&
              !(
                (binding.kind === 'let' || binding.kind === 'const') &&
                binding.path.findParent(
                  (ancestor) => ancestor === parent.get('body')
                )
              )
          )
        ) ||
        violation.node.start == null ||
        path.node.start == null ||
        violation.node.start <= path.node.start
    )
  )
    return undefined;
  return resolveGtExportFromBinding(binding, typeName);
}

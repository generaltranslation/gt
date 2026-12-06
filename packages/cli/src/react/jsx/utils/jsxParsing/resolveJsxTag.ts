import { Binding, NodePath, Scope } from '@babel/traverse';
import * as t from '@babel/types';
import { GT_LIBRARIES } from '../../../../types/libraries.js';
import { GT_TRANSLATION_FUNCS } from '../constants.js';

function isGtLibrarySource(source: string): boolean {
  return GT_LIBRARIES.some(
    (lib) => source === lib || source.startsWith(`${lib}/`)
  );
}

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
    isGtLibrarySource(source.value)
  );
}

function isGtExportName(name: string): boolean {
  return (GT_TRANSLATION_FUNCS as readonly string[]).includes(name);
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
      isGtLibrarySource(declaration.node.source.value) &&
      isGtExportName(importedName)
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
        isGtExportName(property.key.name)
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
    !isGtExportName(init.property.name)
  ) {
    return undefined;
  }
  if (isGtRequireCall(init.object, bindingPath.scope))
    return init.property.name;
  if (t.isIdentifier(init.object)) {
    const sourceBinding = bindingPath.scope.getBinding(init.object.name);
    if (
      sourceBinding?.path.isVariableDeclarator() &&
      sourceBinding.constant &&
      isGtRequireCall(sourceBinding.path.node.init, sourceBinding.path.scope)
    ) {
      return init.property.name;
    }
  }
  return undefined;
}

export function resolveJsxTag(
  path: NodePath,
  typeName: string | null | undefined,
  importAliases: Record<string, string>
): { canonical?: string; shadowed: boolean } {
  if (!typeName) return { shadowed: false };
  const binding = path.scope.getBinding(typeName);
  if (!binding) return { canonical: importAliases[typeName], shadowed: false };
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
    return { shadowed: true };
  const canonical = resolveGtExportFromBinding(binding, typeName);
  if (canonical === undefined) return { shadowed: true };
  return { canonical, shadowed: false };
}

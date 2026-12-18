import type { NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import {
  isGTMessageHelperName,
  isGTMessageImportSource,
  type GTMessageHelperName,
} from 'generaltranslation/internal';
import type { ParsingConfig } from '../types.js';

/** Original name of the message helper a callee or tag refers to. */
export function getHelperName(
  callee: NodePath,
  config: ParsingConfig
): GTMessageHelperName | undefined {
  if (config.vue && callee.isMemberExpression() && !callee.node.computed) {
    const { object, property } = callee.node;
    if (
      t.isIdentifier(object) &&
      t.isIdentifier(property) &&
      callee.get('object').referencesImport('gt-i18n', '*') &&
      isGTMessageHelperName(property.name)
    )
      return property.name;
  }
  const imported = getNamedImport(callee);
  if (!imported) return;
  const name = isGTMessageImportSource(imported.source)
    ? imported.name
    : config.vue?.resolveHelper(imported.source, imported.name);
  if (name && isGTMessageHelperName(name)) return name;
}

function getNamedImport(
  callee: NodePath
): { name: string; source: string } | undefined {
  if (!callee.isIdentifier()) return;
  const binding = callee.scope.getBinding(callee.node.name);
  if (
    !binding?.path.isImportSpecifier() ||
    binding.path.node.importKind === 'type' ||
    !binding.path.parentPath.isImportDeclaration() ||
    binding.path.parentPath.node.importKind === 'type'
  ) {
    return;
  }
  return {
    name: getImportedName(binding.path.node),
    source: binding.path.parentPath.node.source.value,
  };
}

export function getImportedName(specifier: t.ImportSpecifier): string {
  return t.isIdentifier(specifier.imported)
    ? specifier.imported.name
    : specifier.imported.value;
}

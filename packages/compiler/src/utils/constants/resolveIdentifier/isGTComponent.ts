import { NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { isGTImportSource, isPluralComponent } from '../gt/helpers';
import { GT_COMPONENT_TYPES } from '../gt/constants';

const USER_VARIABLE_COMPONENT_NAMES: ReadonlySet<string> = new Set([
  GT_COMPONENT_TYPES.Var,
  GT_COMPONENT_TYPES.Num,
  GT_COMPONENT_TYPES.Currency,
  GT_COMPONENT_TYPES.DateTime,
  GT_COMPONENT_TYPES.RelativeTime,
  GT_COMPONENT_TYPES.N,
]);

/**
 * Given a NodePath to the first argument of a jsx() call (the component identifier),
 * resolve it to its original imported name from a GT source.
 * Returns null if the identifier is not imported from a GT library.
 */
export function resolveFirstArgGTName(
  firstArgPath: NodePath<t.Expression>
): string | null {
  if (!firstArgPath.isIdentifier()) return null;

  const binding = firstArgPath.scope.getBinding(firstArgPath.node.name);
  if (!binding || !binding.path.isImportSpecifier()) return null;

  const imported = binding.path.node.imported;
  const originalName = t.isIdentifier(imported)
    ? imported.name
    : imported.value;

  const parentPath = binding.path.parentPath;
  if (!parentPath?.isImportDeclaration()) return null;

  const importSource = parentPath.node.source.value;
  if (!isGTImportSource(importSource)) return null;

  return originalName;
}

/** Check if first arg of jsx call is user-written T (not GtInternalTranslateJsx) */
export function isUserTranslationComponent(
  firstArgPath: NodePath<t.Expression>
): boolean {
  return resolveFirstArgGTName(firstArgPath) === GT_COMPONENT_TYPES.T;
}

/** Check if first arg is user-written Var, Num, Currency, DateTime, RelativeTime, or N */
export function isUserVariableComponent(
  firstArgPath: NodePath<t.Expression>
): boolean {
  const name = resolveFirstArgGTName(firstArgPath);
  return name !== null && USER_VARIABLE_COMPONENT_NAMES.has(name);
}

/** Check if first arg is Select, Plural or Ordinal */
export function isGTBranchComponent(
  firstArgPath: NodePath<t.Expression>
): boolean {
  const name = resolveFirstArgGTName(firstArgPath);
  return name === GT_COMPONENT_TYPES.Select || isPluralComponent(name);
}

/** Check if first arg is Derive */
export function isGTDeriveComponent(
  firstArgPath: NodePath<t.Expression>
): boolean {
  const name = resolveFirstArgGTName(firstArgPath);
  return name === GT_COMPONENT_TYPES.Derive;
}

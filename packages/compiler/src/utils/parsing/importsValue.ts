import * as t from '@babel/types';

/**
 * Whether a file imports one of `names` from one of `sources` by name, to call
 * it. A type is erased before the file runs, and a namespace does not show
 * which of its members the file uses, so neither says what the file does.
 * With `offNamespace`, a name the file reads off the namespace counts too.
 */
export function importsValue(
  ast: t.File,
  sources: readonly string[],
  names: readonly string[],
  offNamespace = false
): boolean {
  const isType = (kind?: string | null) => kind === 'type' || kind === 'typeof';
  const namespaces: string[] = [];
  const byName = ast.program.body.some(
    (statement) =>
      t.isImportDeclaration(statement) &&
      !isType(statement.importKind) &&
      sources.includes(statement.source.value) &&
      statement.specifiers.some((specifier) => {
        if (t.isImportNamespaceSpecifier(specifier)) {
          namespaces.push(specifier.local.name);
        }
        return (
          t.isImportSpecifier(specifier) &&
          !isType(specifier.importKind) &&
          names.includes(
            t.isIdentifier(specifier.imported)
              ? specifier.imported.name
              : specifier.imported.value
          )
        );
      })
  );
  if (byName || !offNamespace || !namespaces.length) return byName;

  let readsMember = false;
  t.traverseFast(ast, (node) => {
    if (
      (t.isJSXMemberExpression(node) ||
        (t.isMemberExpression(node) && !node.computed)) &&
      (t.isIdentifier(node.object) || t.isJSXIdentifier(node.object)) &&
      namespaces.includes(node.object.name) &&
      (t.isIdentifier(node.property) || t.isJSXIdentifier(node.property)) &&
      names.includes(node.property.name)
    ) {
      readsMember = true;
    }
  });
  return readsMember;
}

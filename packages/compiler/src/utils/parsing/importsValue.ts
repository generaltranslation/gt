import * as t from '@babel/types';

/**
 * Whether a file imports one of `names` from one of `sources` by name, to call
 * it. A type is erased before the file runs, and a namespace does not show
 * which of its members the file uses, so neither says what the file does.
 */
export function importsValue(
  ast: t.File,
  sources: readonly string[],
  names: readonly string[]
): boolean {
  const isType = (kind?: string | null) => kind === 'type' || kind === 'typeof';
  return ast.program.body.some(
    (statement) =>
      t.isImportDeclaration(statement) &&
      !isType(statement.importKind) &&
      sources.includes(statement.source.value) &&
      statement.specifiers.some(
        (specifier) =>
          t.isImportSpecifier(specifier) &&
          !isType(specifier.importKind) &&
          names.includes(
            t.isIdentifier(specifier.imported)
              ? specifier.imported.name
              : specifier.imported.value
          )
      )
  );
}

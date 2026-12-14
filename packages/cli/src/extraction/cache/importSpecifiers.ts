import * as t from '@babel/types';

/** What a file names other files by. */
export type ImportSpecifiers = {
  /** In imports, re-exports, import() and require() calls, import types and module declarations. */
  specifiers: string[];
  /** In `/// <reference path="..." />` comments. */
  references: string[];
};

const REFERENCE_PATH = /^\/\s*<reference\s+path\s*=\s*(['"])([^'"]+)\1/;

function literalValue(node: t.Node | null | undefined): string | undefined {
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node) && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked ?? undefined;
  }
  if (t.isTSLiteralType(node)) return literalValue(node.literal);
}

/** The specifiers a parsed file names, read from its syntax tree. */
export function importSpecifiers(ast: t.File): ImportSpecifiers {
  const specifiers = new Set<string>();
  const add = (node: t.Node | null | undefined) => {
    const value = literalValue(node);
    if (value !== undefined) specifiers.add(value);
  };
  t.traverseFast(ast.program, (node) => {
    if (
      t.isImportDeclaration(node) ||
      t.isExportAllDeclaration(node) ||
      t.isExportNamedDeclaration(node)
    ) {
      add(node.source);
    } else if (t.isCallExpression(node)) {
      if (
        t.isImport(node.callee) ||
        t.isIdentifier(node.callee, { name: 'require' })
      ) {
        add(node.arguments[0]);
      }
    } else if (t.isImportExpression(node)) {
      add(node.source);
    } else if (t.isTSExternalModuleReference(node)) {
      add(node.expression);
    } else if (t.isTSImportType(node)) {
      add(node.argument);
    } else if (t.isTSModuleDeclaration(node)) {
      add(node.id);
    }
  });
  const references: string[] = [];
  for (const comment of ast.comments ?? []) {
    const reference =
      comment.type === 'CommentLine' && REFERENCE_PATH.exec(comment.value);
    if (reference) references.push(reference[2]!);
  }
  return { specifiers: [...specifiers].sort(), references };
}

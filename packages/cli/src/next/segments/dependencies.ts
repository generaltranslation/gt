import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import * as t from '@babel/types';
import type { Updates } from 'generaltranslation';

/** Match the literal parts of a tag even if a helper received its translator as a callback. */
export function indexTemplates(updates: Updates) {
  const index = new Map<string, string[]>();
  for (const { source, dataFormat, metadata } of updates) {
    if (dataFormat !== 'MESSAGE_TREE' || !metadata.hash) continue;
    const parts = [''];
    for (const part of Array.isArray(source) ? source : [source]) {
      if (typeof part === 'string') parts[parts.length - 1] += part;
      else parts.push('');
    }
    // Without literal text every unrelated plural would be a match.
    if (!parts.some(Boolean)) continue;
    const key = JSON.stringify(parts);
    const hashes = index.get(key) ?? [];
    hashes.push(metadata.hash);
    index.set(key, hashes);
  }
  return index;
}

/** Type imports never render. Follow both server and client edges, including lazy components. */
export function dependencies(
  ast: t.File,
  templates: Map<string, string[]>,
  hashes: string[],
  file: string
) {
  const imports = new Set<string>();
  t.traverseFast(ast.program, (node) => {
    if (t.isImportDeclaration(node)) {
      if (
        node.importKind !== 'type' &&
        (!node.specifiers.length ||
          node.specifiers.some(
            (s) => !t.isImportSpecifier(s) || s.importKind !== 'type'
          ))
      )
        imports.add(node.source.value);
    } else if (
      t.isExportAllDeclaration(node) ||
      t.isExportNamedDeclaration(node)
    ) {
      if (
        node.source &&
        node.exportKind !== 'type' &&
        (t.isExportAllDeclaration(node) ||
          !node.specifiers.length ||
          node.specifiers.some(
            (s) => !t.isExportSpecifier(s) || s.exportKind !== 'type'
          ))
      )
        imports.add(node.source.value);
    } else if (
      t.isImportExpression(node) ||
      (t.isCallExpression(node) &&
        (t.isImport(node.callee) ||
          t.isIdentifier(node.callee, { name: 'require' })))
    ) {
      const specifier = t.isImportExpression(node)
        ? node.source
        : node.arguments[0];
      if (t.isStringLiteral(specifier)) imports.add(specifier.value);
      else if (t.isTemplateLiteral(specifier) && !specifier.expressions.length)
        imports.add(specifier.quasis[0]!.value.cooked!);
      else
        throw new Error(
          createDiagnosticMessage({
            source: 'gt',
            severity: 'Error',
            whatHappened: `Cannot trace a dynamic import in ${file}`,
            fix: 'Use a literal module path or disable experimentalSplitTranslations',
          })
        );
    } else if (t.isTaggedTemplateExpression(node)) {
      const key = JSON.stringify(node.quasi.quasis.map((q) => q.value.cooked));
      const matches = templates.get(key);
      if (matches) hashes.push(...matches);
    }
  });
  return imports;
}

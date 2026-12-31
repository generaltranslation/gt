import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import * as t from '@babel/types';
import {
  isGTMessageHelperName,
  isGTMessageImportSource,
} from 'generaltranslation/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { GT_TRANSLATION_FUNCS } from '../../react/jsx/utils/constants.js';
import { readSourceFile } from '../../react/jsx/utils/crossFileReads.js';
import { getSourceParserPlugins } from '../../react/jsx/utils/sourceParserPlugins.js';
import { getImportedName } from '../../react/jsx/utils/stringParsing/extractMessageTrees/imports.js';
import {
  GT_LIBRARIES,
  REACT_LIBRARIES,
  isGTImportSource,
} from '../../types/libraries.js';
import type { SiteResult } from './types.js';

const traverse = traverseModule.default || traverseModule;

type Origin = { source: string; name: string };

function recognized({ source, name }: Origin) {
  return (
    (isGTImportSource(source, REACT_LIBRARIES) &&
      GT_TRANSLATION_FUNCS.includes(name)) ||
    (isGTMessageImportSource(source) && isGTMessageHelperName(name))
  );
}

function importedName(specifier: t.ImportDeclaration['specifiers'][number]) {
  if (t.isImportDefaultSpecifier(specifier)) return 'default';
  if (t.isImportNamespaceSpecifier(specifier)) return '*';
  if (t.isImportSpecifier(specifier) && specifier.importKind !== 'type') {
    return getImportedName(specifier);
  }
}

export function forwards(ast: t.File) {
  const imports = new Map<string, Origin>();
  const exports = new Map<string, Origin>();
  for (const node of ast.program.body) {
    if (!t.isImportDeclaration(node) || node.importKind === 'type') continue;
    for (const specifier of node.specifiers) {
      const name = importedName(specifier);
      if (name)
        imports.set(specifier.local.name, { source: node.source.value, name });
    }
  }
  for (const node of ast.program.body) {
    if (
      t.isExportDefaultDeclaration(node) &&
      t.isIdentifier(node.declaration)
    ) {
      const imported = imports.get(node.declaration.name);
      if (imported) exports.set('default', imported);
    }
    if (!t.isExportNamedDeclaration(node) || node.exportKind === 'type')
      continue;
    for (const specifier of node.specifiers) {
      if (t.isExportNamespaceSpecifier(specifier) && node.source) {
        exports.set(specifier.exported.name, {
          source: node.source.value,
          name: '*',
        });
        continue;
      }
      if (!t.isExportSpecifier(specifier) || specifier.exportKind === 'type')
        continue;
      const name = specifier.local.name;
      const origin = node.source
        ? { source: node.source.value, name }
        : imports.get(name);
      if (origin) {
        const exported = specifier.exported;
        exports.set(
          t.isIdentifier(exported) ? exported.name : exported.value,
          origin
        );
      }
    }
  }
  return exports;
}

/** Only named, explicit forwards prove a GT binding; star exports can be ambiguous. */
export function createReexports(
  resolve: (file: string, source: string) => string | undefined,
  packageSource: (file: string, source: string) => string
) {
  const summaries = new Map<string, Map<string, Origin>>();
  const followed = new Set<string>();
  const pending: { file: string; key: string; start?: number; end?: number }[] =
    [];
  const opaque = new Map<string, { file: string; node: t.Node }[]>();
  const namespaces = new Map<string, Set<string>>();
  function origin(
    file: string,
    { source, name }: Origin,
    consume: boolean
  ): Origin | undefined {
    const seen = new Set<string>();
    while (!isGTImportSource(source, GT_LIBRARIES)) {
      const target = resolve(file, source);
      if (!target) return;
      if (name === '*') {
        source = target;
        break;
      }
      const key = target + '\0' + name;
      if (seen.has(key)) return;
      seen.add(key);
      let summary = summaries.get(target);
      if (!summary) {
        try {
          const code = readSourceFile(target);
          summary = code.includes('export')
            ? forwards(
                parse(code, {
                  sourceType: 'module',
                  plugins: getSourceParserPlugins(target),
                })
              )
            : new Map();
        } catch {
          // The scan of the target itself reports its parse or read failure.
          summary = new Map();
        }
        summaries.set(target, summary);
      }
      const next = summary.get(name);
      if (!next) return;
      file = target;
      source = packageSource(file, next.source);
      name = next.name;
    }
    if (name !== '*' && !recognized({ source, name })) return;
    if (consume) for (const key of seen) followed.add(key);
    return { source, name };
  }

  function markOpaque(file: string, source: string, node: t.Node) {
    if (isGTImportSource(source, GT_LIBRARIES)) return;
    const target = resolve(file, source);
    if (!target) return;
    const uses = opaque.get(target) ?? [];
    uses.push({ file, node });
    opaque.set(target, uses);
  }

  function normalize(file: string, ast: t.File) {
    const summary = forwards(ast);
    summaries.set(file, summary);
    // Defer the scanner's warning for an explicit re-export until every importer has been scanned.
    function keep(name: string, node: t.Node) {
      const entry = summary.get(name);
      const match = entry && origin(file, entry, false);
      if (!match) return true;
      if (match.name === '*' && !isGTImportSource(match.source, GT_LIBRARIES)) {
        const targets = namespaces.get(file) ?? new Set<string>();
        targets.add(match.source);
        namespaces.set(file, targets);
        return false;
      }
      pending.push({
        file,
        key: file + '\0' + name,
        start: node.start ?? undefined,
        end: node.end ?? undefined,
      });
      return false;
    }
    ast.program.body = ast.program.body.filter((node) => {
      if (t.isExportDefaultDeclaration(node)) return keep('default', node);
      if (t.isExportAllDeclaration(node) && node.exportKind !== 'type') {
        markOpaque(file, node.source.value, node);
      }
      if (t.isExportNamedDeclaration(node) && node.exportKind !== 'type') {
        node.specifiers = node.specifiers.filter((specifier) =>
          t.isExportNamespaceSpecifier(specifier)
            ? keep(specifier.exported.name, specifier)
            : !t.isExportSpecifier(specifier) ||
              specifier.exportKind === 'type' ||
              keep(
                t.isIdentifier(specifier.exported)
                  ? specifier.exported.name
                  : specifier.exported.value,
                specifier
              )
        );
      }
      return true;
    });

    normalizeBindings(file, ast, true);
  }

  function normalizeBindings(
    file: string,
    ast: t.File,
    trackConsumers: boolean
  ) {
    const additions: t.ImportDeclaration[] = [];
    for (const node of ast.program.body) {
      if (
        !t.isImportDeclaration(node) ||
        node.importKind === 'type' ||
        isGTImportSource(node.source.value, GT_LIBRARIES)
      )
        continue;
      node.specifiers = node.specifiers.filter((specifier) => {
        if (t.isImportNamespaceSpecifier(specifier)) return true;
        const name = importedName(specifier);
        const entry =
          name &&
          origin(file, { source: node.source.value, name }, trackConsumers);
        if (!entry) return true;
        additions.push(
          t.importDeclaration(
            [
              entry.name === '*'
                ? t.importNamespaceSpecifier(specifier.local)
                : t.importSpecifier(specifier.local, t.identifier(entry.name)),
            ],
            t.stringLiteral(entry.source)
          )
        );
        return false;
      });
    }
    ast.program.body.push(...additions);
    additions.length = 0;
    if (
      ast.program.body.some(
        (node) =>
          t.isImportDeclaration(node) &&
          node.specifiers.some((s) => t.isImportNamespaceSpecifier(s))
      )
    ) {
      traverse(ast, {
        ImportNamespaceSpecifier(path) {
          const declaration = path.parentPath;
          if (
            !declaration.isImportDeclaration() ||
            declaration.node.importKind === 'type'
          )
            return;
          const source = declaration.node.source.value;
          if (!isGTImportSource(source, GT_LIBRARIES) && !resolve(file, source))
            return;
          const binding = path.scope.getBinding(path.node.local.name);
          if (!binding?.constant) {
            if (trackConsumers) markOpaque(file, source, path.node);
            return;
          }
          const locals = new Map<string, string>();
          for (const ref of binding.referencePaths) {
            let current = ref;
            let from = source;
            while (true) {
              const member = current.parentPath;
              const jsx = member?.isJSXMemberExpression();
              const name = jsx
                ? member.node.property.name
                : member?.isMemberExpression() &&
                    !member.node.computed &&
                    t.isIdentifier(member.node.property)
                  ? member.node.property.name
                  : undefined;
              if (!member || !name) {
                if (trackConsumers) markOpaque(file, from, current.node);
                break;
              }
              // Direct namespace JSX and compiled factory calls are handled by the canonical scanner.
              if (
                current === ref &&
                isGTImportSource(source, GT_LIBRARIES) &&
                GT_TRANSLATION_FUNCS.includes(name)
              )
                break;
              const entry = origin(
                file,
                { source: from, name },
                trackConsumers
              );
              if (!entry) break;
              if (entry.name === '*') {
                from = entry.source;
                current = member;
                continue;
              }
              const key = entry.source + '\0' + entry.name;
              let local = locals.get(key);
              if (!local) {
                local = path.scope.generateUidIdentifier(entry.name).name;
                locals.set(key, local);
                additions.push(
                  t.importDeclaration(
                    [
                      t.importSpecifier(
                        t.identifier(local),
                        t.identifier(entry.name)
                      ),
                    ],
                    t.stringLiteral(entry.source)
                  )
                );
              }
              member.replaceWith(
                jsx ? t.jsxIdentifier(local) : t.identifier(local)
              );
              break;
            }
          }
        },
      });
      traverse.cache.clear();
    }
    ast.program.body.push(...additions);
  }

  normalize.bindings = normalizeBindings;
  normalize.markOpaque = markOpaque;
  normalize.finish = (results: Map<string, SiteResult>) => {
    // A lazy consumer of a namespace can read any binding reachable through that namespace.
    const consumers = new Map(opaque);
    for (const [file, uses] of opaque) {
      const reachable = new Set([file]);
      for (const current of reachable) {
        for (const target of namespaces.get(current) ?? [])
          reachable.add(target);
      }
      for (const target of reachable) {
        if (target === file) continue;
        consumers.set(target, [...(consumers.get(target) ?? []), ...uses]);
      }
    }
    const reported = new Set<string>();
    for (const { file, key, start, end } of pending) {
      if (!reported.has(file)) {
        reported.add(file);
        for (const use of consumers.get(file) ?? []) {
          results.get(use.file)?.diagnostics.push({
            code: 'unresolved-consumer',
            start: use.node.start ?? undefined,
            end: use.node.end ?? undefined,
            message: createDiagnosticMessage({
              whatHappened:
                'Could not determine which re-exported GT bindings this expression uses',
            }),
          });
        }
      }
      if (followed.has(key) && !consumers.has(file)) continue;
      results.get(file)?.diagnostics.push({
        code: 'unresolved-export',
        start,
        end,
        message: createDiagnosticMessage({
          whatHappened:
            'A re-exported GT binding could not be fully followed through named imports in the selected files',
        }),
      });
    }
  };
  return normalize;
}

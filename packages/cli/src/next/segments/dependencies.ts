import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import type { MessageTree } from '@generaltranslation/icu';
import traverseModule, { type Binding, type NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { hashUpdate } from '../../extraction/postProcess.js';
import { getHelperName } from '../../react/jsx/utils/stringParsing/extractMessageTrees/imports.js';
import { processMessage } from '../../react/jsx/utils/stringParsing/extractMessageTrees/processMessage.js';
import type { ParsingOutput } from '../../react/jsx/utils/stringParsing/types.js';
import { loadTypeScript } from '../../react/jsx/utils/typeChecker.js';

const traverse = traverseModule.default || traverseModule;

function fromHook(path: NodePath | undefined) {
  if (!path?.isIdentifier()) return false;
  const init = path.resolve();
  const call = init.isAwaitExpression() ? init.get('argument') : init;
  if (!call.isCallExpression()) return false;
  const hook = getHelperName(call.get('callee'));
  return hook === 'useGT' || hook === 'getGT';
}

/** Empty pieces preserve the number of slots, including adjacent and trailing placeholders. */
export function messagePattern(source: MessageTree) {
  if (typeof source === 'string') return;
  const pieces = [''];
  for (const node of source) {
    if (typeof node === 'string') pieces[pieces.length - 1] += node;
    else pieces.push('');
  }
  return JSON.stringify(pieces);
}

type TemplatePattern = { key: string; source?: string; local: boolean };

function tagSource(path: NodePath) {
  while (path.isMemberExpression() || path.isCallExpression()) {
    path = path.isMemberExpression() ? path.get('object') : path.get('callee');
  }
  if (!path.isIdentifier()) return;
  const source = path.scope.getBinding(path.node.name)?.path.parentPath;
  if (source?.isImportDeclaration()) return source.node.source.value;
}

function receivesHookTag(binding: Binding) {
  const fn = binding.scope.path;
  if (!fn.isFunction()) return false;
  const index = fn.node.params.indexOf(binding.identifier);
  if (index < 0) return false;
  const name = fn.isFunctionDeclaration()
    ? fn.node.id
    : fn.parentPath?.isVariableDeclarator() && fn.parentPath.node.id;
  if (!name || !t.isIdentifier(name)) return false;
  const refs = fn.scope.parent?.getBinding(name.name)?.referencePaths;
  return (
    refs?.length &&
    refs.every((ref) => {
      const call = ref.parentPath;
      if (!call?.isCallExpression() || call.node.callee !== ref.node)
        return false;
      const arg = call.get('arguments')[index];
      return fromHook(arg?.isCallExpression() ? arg.get('callee') : arg);
    })
  );
}

/** Only supplement the CLI when a tag may have reached the template indirectly. */
async function callbackHashes(
  ast: t.File,
  file: string,
  hashes: string[],
  unresolved: string[],
  patterns: TemplatePattern[]
) {
  const candidates: NodePath<t.TaggedTemplateExpression>[] = [];
  traverse(ast, {
    TaggedTemplateExpression(path) {
      const tag = path.get('tag');
      if (getHelperName(tag) || fromHook(tag)) return;
      if (tag.isIdentifier()) {
        const binding = tag.scope.getBinding(tag.node.name);
        if (binding?.kind === 'param' && receivesHookTag(binding)) return;
        const init = tag.resolve();
        if (
          getHelperName(init) ||
          (init.isCallExpression() &&
            (getHelperName(init.get('callee')) || fromHook(init.get('callee'))))
        )
          return;
      }
      candidates.push(path);
    },
  });
  if (!candidates.length) return;
  await loadTypeScript(file);
  for (const tag of candidates) {
    const output: ParsingOutput = {
      updates: [],
      errors: [],
      warnings: new Set(),
    };
    const options = t.isCallExpression(tag.node.tag)
      ? tag.node.tag.arguments
      : undefined;
    if (options) {
      processMessage(tag, options, file, { file }, output);
      if (output.updates.length) {
        for (const update of output.updates) hashes.push(hashUpdate(update));
        continue;
      }
    }
    processMessage(tag, undefined, file, { file }, output);
    for (const update of output.updates) unresolved.push(hashUpdate(update));
    if (!output.updates.length) {
      const source = tagSource(tag.get('tag'));
      const key = JSON.stringify(
        tag.node.quasi.quasis.map((part) => part.value.cooked)
      );
      patterns.push({
        key,
        source,
        local: !source || isGTMessageImportSource(source),
      });
    }
  }
}

/** Type imports never render. Follow both server and client edges, including lazy components. */
export async function dependencies(ast: t.File, file: string) {
  const imports = new Set<string>();
  const requires = new Set<string>();
  let hasTags = false;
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
      const targets =
        t.isCallExpression(node) && t.isIdentifier(node.callee)
          ? requires
          : imports;
      if (t.isStringLiteral(specifier)) targets.add(specifier.value);
      else if (t.isTemplateLiteral(specifier) && !specifier.expressions.length)
        targets.add(specifier.quasis[0]!.value.cooked!);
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
      hasTags = true;
    }
  });
  const hashes: string[] = [];
  const unresolved: string[] = [];
  const patterns: TemplatePattern[] = [];
  if (hasTags) await callbackHashes(ast, file, hashes, unresolved, patterns);
  const client = ast.program.directives.some(
    (d) => d.value.value === 'use client'
  );
  return { imports, requires, client, hashes, unresolved, patterns };
}

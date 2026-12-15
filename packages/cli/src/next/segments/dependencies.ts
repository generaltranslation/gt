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
import {
  importedValue,
  literalSpecifier,
  type ImportedValue,
} from './imports.js';
import {
  compiledTemplate,
  messageCallHash,
  msgTemplate,
} from './messageCalls.js';
import { messageHelper, type MessageImports } from './messageExports.js';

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
  if (typeof source === 'string') return [source];
  const pieces = [''];
  for (const node of source) {
    if (typeof node === 'string') pieces[pieces.length - 1] += node;
    else pieces.push('');
  }
  return pieces;
}

type TemplatePattern = { pieces: string[][]; source?: string; local: boolean };

/** Parts splice in their own slots and derived values add text within the current piece. */
function templatePieces(
  template: NodePath<t.TemplateLiteral>,
  imports?: MessageImports
) {
  let current = [''];
  const pieces = [current];
  const active = new Set<t.TemplateLiteral>();
  function append(text: string) {
    current[current.length - 1] += text;
  }
  function visit(quasi: NodePath<t.TemplateLiteral>) {
    if (active.has(quasi.node)) return;
    active.add(quasi.node);
    const expressions = quasi.get('expressions');
    for (const [i, text] of quasi.node.quasis.entries()) {
      append(text.value.cooked ?? text.value.raw);
      const hole = expressions[i]?.resolve();
      if (!hole) break;
      if (
        hole.isTaggedTemplateExpression() &&
        messageHelper(hole.get('tag'), imports) === 'part'
      ) {
        visit(hole.get('quasi'));
      } else if (
        hole.isCallExpression() &&
        messageHelper(hole.get('callee'), imports) === 'derive'
      ) {
        const value = hole.get('arguments')[0]?.resolve();
        if (value?.isStringLiteral()) append(value.node.value);
        else current.push('');
      } else {
        current = [''];
        pieces.push(current);
      }
    }
    active.delete(quasi.node);
  }
  visit(template);
  return pieces;
}

/** Unknown derived values can be empty, but cannot span a placeholder. */
export function matchesDerivedText(parts: string[], text: string) {
  const prefix = parts[0]!; // Each piece starts with a literal, possibly empty.
  if (parts.length === 1) return text === prefix;
  if (!text.startsWith(prefix)) return false;
  let offset = prefix.length;
  for (let i = 1; i < parts.length - 1; i++) {
    const literal = parts[i]!;
    const index = text.indexOf(literal, offset);
    if (index < 0) return false;
    offset = index + literal.length;
  }
  const suffix = parts[parts.length - 1]!;
  return text.length >= offset + suffix.length && text.endsWith(suffix);
}

function tagSource(path: NodePath) {
  while (path.isMemberExpression() || path.isCallExpression()) {
    path = path.isMemberExpression() ? path.get('object') : path.get('callee');
  }
  if (!path.isIdentifier()) return;
  const source = path.scope.getBinding(path.node.name)?.path.parentPath;
  if (source?.isImportDeclaration()) return source.node.source.value;
}

type FunctionLookup = (ref: ImportedValue) => boolean;
function skipCallback(
  binding: Binding,
  compiled: boolean,
  isLocalFunction?: FunctionLookup
) {
  const fn = binding.scope.path;
  if (!fn.isFunction()) return false;
  const index = fn.node.params.indexOf(binding.identifier);
  if (index < 0) return false;
  const name = fn.isFunctionDeclaration()
    ? fn.node.id
    : fn.parentPath?.isVariableDeclarator() && fn.parentPath.node.id;
  if (!name || !t.isIdentifier(name)) return false;
  const refs = fn.scope.parent?.getBinding(name.name)?.referencePaths;
  // Compiled parameters reach this check only after parameterTag verifies the default guard.
  const [write] = binding.constantViolations;
  const fallback = write?.isAssignmentExpression()
    ? write.get('right')
    : undefined;
  return (
    refs?.length &&
    refs.every((ref) => {
      const call = ref.parentPath;
      if (!call?.isCallExpression() || call.node.callee !== ref.node)
        return false;
      const arg = call.get('arguments')[index];
      // The regular extractor already follows named hook arguments, but cannot read ES5 templates.
      if (compiled) {
        if (
          call.node.arguments.slice(0, index).some((a) => t.isSpreadElement(a))
        )
          return false;
        const value = arg ?? fallback;
        if (!value) return false;
        if (value.resolve().isFunction()) return true;
        const imported = importedValue(value);
        return imported && isLocalFunction?.(imported);
      }
      return fromHook(arg?.isCallExpression() ? arg.get('callee') : arg);
    })
  );
}

type MessageReferences = {
  msgHashes: string[];
  hashes: string[];
  unresolved: string[];
  patterns: TemplatePattern[];
  hasCompiledTemplates: boolean;
};

export async function supplementalHashes(
  ast: t.File,
  file: string,
  refs: MessageReferences,
  imports?: MessageImports,
  isLocalFunction?: FunctionLookup
) {
  const { hashes, unresolved, patterns, hasCompiledTemplates } = refs;
  function readCall(
    path: NodePath<t.CallExpression | t.OptionalCallExpression>
  ) {
    const result = messageCallHash(path, imports);
    if (result) (result.msg ? refs.msgHashes : hashes).push(result.hash);
  }
  const candidates: NodePath<t.TaggedTemplateExpression>[] = [];
  const restored = new WeakMap<
    t.TaggedTemplateExpression,
    NonNullable<ReturnType<typeof compiledTemplate>>
  >();
  traverse(ast, {
    CallExpression: {
      exit(path) {
        const template =
          hasCompiledTemplates && compiledTemplate(path, imports);
        if (template) {
          restored.set(template.node, template);
          path.replaceWith(template.node);
          return;
        }
        readCall(path);
      },
    },
    OptionalCallExpression: readCall,
    TaggedTemplateExpression(path) {
      const tag = path.get('tag');
      const compiledSite = restored.get(path.node);
      if (!compiledSite && (getHelperName(tag) || fromHook(tag))) return;
      if (messageHelper(tag, imports) === 'part') return;
      if (
        compiledSite?.parameter &&
        skipCallback(compiledSite.parameter, true, isLocalFunction)
      )
        return;
      if (!compiledSite && tag.isIdentifier()) {
        const binding = tag.scope.getBinding(tag.node.name);
        if (binding?.kind === 'param' && skipCallback(binding, false)) return;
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
    const site = restored.get(tag.node);
    const msg = msgTemplate(tag.get('tag'), imports);
    const options = msg
      ? msg.options
      : site
        ? site.options
        : t.isCallExpression(tag.node.tag)
          ? tag.node.tag.arguments
          : undefined;
    processMessage(tag, options, file, { file }, output);
    const target = msg
      ? refs.msgHashes
      : options || site?.exact
        ? hashes
        : unresolved;
    for (const update of output.updates) target.push(hashUpdate(update));
    if (!output.updates.length && options) {
      processMessage(tag, undefined, file, { file }, output);
      for (const update of output.updates) unresolved.push(hashUpdate(update));
    }
    if (!output.updates.length) {
      const source = tagSource(tag.get('tag'));
      patterns.push({
        pieces: templatePieces(tag.get('quasi'), imports),
        source,
        local: !source || isGTMessageImportSource(source),
      });
    }
  }
}

/** Type imports never render. Follow both server and client edges, including lazy components. */
export async function dependencies(ast: t.File, file: string) {
  const imports = new Map<string, string[]>();
  const requires = new Map<string, string[]>();
  let hasTags = false;
  let hasCompiledTemplates = false;
  let hasCalls = false;
  t.traverseFast(ast.program, (node) => {
    if (t.isImportDeclaration(node)) {
      if (
        node.importKind !== 'type' &&
        (!node.specifiers.length ||
          node.specifiers.some(
            (s) => !t.isImportSpecifier(s) || s.importKind !== 'type'
          ))
      )
        imports.set(node.source.value, []);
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
        imports.set(node.source.value, []);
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
      const source = literalSpecifier(specifier);
      if (source) targets.set(source, []);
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
    } else if (t.isIdentifier(node, { name: '__makeTemplateObject' })) {
      hasCompiledTemplates = true;
    } else if (t.isCallExpression(node) || t.isOptionalCallExpression(node)) {
      hasCalls = true;
    }
  });
  const refs: MessageReferences = {
    msgHashes: [],
    hashes: [],
    unresolved: [],
    patterns: [],
    hasCompiledTemplates,
  };
  const readsMessages = [...imports.keys(), ...requires.keys()].some(
    isGTMessageImportSource
  );
  // Read compiled templates on a fresh tree once all their imported arguments have resolved.
  if (!hasCompiledTemplates && (hasTags || (hasCalls && readsMessages)))
    await supplementalHashes(ast, file, refs);
  const client = ast.program.directives.some(
    (d) => d.value.value === 'use client'
  );
  return { imports, requires, client, ...refs, readsMessages };
}

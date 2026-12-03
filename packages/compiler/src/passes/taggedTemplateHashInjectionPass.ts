import { type NodePath, type TraverseOptions } from '@babel/traverse';
import * as t from '@babel/types';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import { TransformState } from '../state/types';
import { injectTaggedTemplateHash } from '../transform/injection/injectTaggedTemplateHash';
import type { MessageTree } from '@generaltranslation/icu';
import {
  keepUnsplit,
  recordChunkHash,
  recordRuntimeReader,
} from '../transform/chunk-translations/chunkTranslationsModule';
import {
  recordSpliceSlot,
  recordUnsplicedSite,
} from '../transform/splice-translations/spliceModuleTransform';
import { GT_IMPORT_SOURCES } from '../utils/constants/gt/constants';
import { createErrorLocation } from '../utils/errors';
import { InvalidLibraryUsageError } from './handleErrors';

const REACT_HOOK_SOURCES = new Set<string>([
  GT_IMPORT_SOURCES.GT_REACT,
  GT_IMPORT_SOURCES.GT_NEXT,
  GT_IMPORT_SOURCES.GT_TANSTACK_START,
  GT_IMPORT_SOURCES.GT_REACT_NATIVE,
]);
const DEFERRED_CALLBACK_CALLEES = new Set([
  'useEffect',
  'useLayoutEffect',
  'useInsertionEffect',
  'useCallback',
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
  'addEventListener',
  'then',
  'catch',
  'finally',
]);
const REACT_COMPONENT_WRAPPERS = new Set(['memo', 'forwardRef']);
const EVENT_HANDLER_PROP = /^on[A-Z]/;
const COMPONENT_NAME = /^[A-Z]/;

function getCalleeName(callee: t.Node): string | undefined {
  if (t.isIdentifier(callee)) return callee.name;
  if (
    t.isMemberExpression(callee) &&
    !callee.computed &&
    t.isIdentifier(callee.property)
  ) {
    return callee.property.name;
  }
  return undefined;
}

function getFunctionComponentName(
  fnPath: NodePath<t.Function>
): string | undefined {
  if (
    (fnPath.isFunctionDeclaration() || fnPath.isFunctionExpression()) &&
    fnPath.node.id
  ) {
    return fnPath.node.id.name;
  }
  const parent = fnPath.parentPath;
  if (
    parent?.isVariableDeclarator() &&
    parent.node.init === fnPath.node &&
    t.isIdentifier(parent.node.id)
  ) {
    return parent.node.id.name;
  }
  return undefined;
}

function containsJsxReturn(body: t.BlockStatement | t.Expression): boolean {
  if (!t.isBlockStatement(body)) {
    return t.isJSXElement(body) || t.isJSXFragment(body);
  }
  let found = false;
  const walk = (node: t.Node | null | undefined) => {
    if (!node || found) return;
    if (t.isFunction(node) || t.isClass(node)) return;
    if (t.isReturnStatement(node)) {
      const arg = node.argument;
      if (arg && (t.isJSXElement(arg) || t.isJSXFragment(arg))) {
        found = true;
      }
      return;
    }
    for (const key of t.VISITOR_KEYS[node.type] ?? []) {
      const child = (node as unknown as Record<string, unknown>)[key];
      if (Array.isArray(child)) {
        for (const item of child) {
          if (item && typeof item === 'object' && 'type' in item) {
            walk(item as t.Node);
          }
        }
      } else if (child && typeof child === 'object' && 'type' in child) {
        walk(child as t.Node);
      }
    }
  };
  for (const stmt of body.body) walk(stmt);
  return found;
}

function isReactFunctionComponent(fnPath: NodePath<t.Function>): boolean {
  if (fnPath.node.async || fnPath.node.generator) return false;
  if (
    fnPath.isClassMethod() ||
    fnPath.isClassPrivateMethod() ||
    fnPath.isObjectMethod()
  ) {
    return false;
  }
  const name = getFunctionComponentName(fnPath);
  if (name && COMPONENT_NAME.test(name)) return true;
  const parent = fnPath.parentPath;
  if (parent?.isCallExpression()) {
    const wrapper = getCalleeName(parent.node.callee);
    if (wrapper && REACT_COMPONENT_WRAPPERS.has(wrapper)) return true;
  }
  return containsJsxReturn(fnPath.node.body);
}

function findEnclosingReactComponent(
  path: NodePath<t.TaggedTemplateExpression>
): NodePath<t.Function> | undefined {
  let prev: NodePath = path;
  let insideJsx = false;
  for (let cur: NodePath | null = path.parentPath; cur; cur = cur.parentPath) {
    if (
      cur.isJSXElement() ||
      cur.isJSXFragment() ||
      cur.isJSXExpressionContainer()
    ) {
      insideJsx = true;
    }
    if (
      cur.isJSXAttribute() &&
      t.isJSXIdentifier(cur.node.name) &&
      EVENT_HANDLER_PROP.test(cur.node.name.name)
    ) {
      return undefined;
    }
    if (cur.isCallExpression() && cur.node.callee !== prev.node) {
      const calleeName = getCalleeName(cur.node.callee);
      if (calleeName && DEFERRED_CALLBACK_CALLEES.has(calleeName)) {
        return undefined;
      }
    }
    if (
      cur.isClassBody() ||
      cur.isClassMethod() ||
      cur.isClassPrivateMethod()
    ) {
      return undefined;
    }
    if (cur.isFunction()) {
      if (isReactFunctionComponent(cur)) return cur;
      if (!insideJsx && cur.node.async) return undefined;
      if (!insideJsx) {
        const parent = cur.parentPath;
        const inInlineJsx =
          parent?.isCallExpression() &&
          parent.findParent(
            (p) =>
              p.isJSXExpressionContainer() ||
              p.isJSXElement() ||
              p.isJSXFragment()
          ) !== null;
        if (!inInlineJsx) return undefined;
      }
    }
    prev = cur;
  }
  return undefined;
}

function subscribeComponentToLiveSwitch(
  path: NodePath<t.TaggedTemplateExpression>,
  importSource: string,
  subscribed: WeakSet<t.Function>,
  hookIds: Map<string, t.Identifier>
): void {
  if (!REACT_HOOK_SOURCES.has(importSource)) return;
  const component = findEnclosingReactComponent(path);
  if (!component || subscribed.has(component.node)) return;
  const program = component.findParent((p) =>
    p.isProgram()
  ) as NodePath<t.Program> | null;
  if (!program) return;
  subscribed.add(component.node);
  let hookId = hookIds.get(importSource);
  if (!hookId) {
    hookId = program.scope.generateUidIdentifier('gtUseLocale');
    hookIds.set(importSource, hookId);
    program.unshiftContainer(
      'body',
      t.importDeclaration(
        [t.importSpecifier(hookId, t.identifier('useLocale'))],
        t.stringLiteral(importSource)
      )
    );
  }
  const hookCall = t.expressionStatement(t.callExpression(hookId, []));
  if (t.isBlockStatement(component.node.body)) {
    component.node.body.body.unshift(hookCall);
  } else {
    component.node.body = t.blockStatement([
      hookCall,
      t.returnStatement(component.node.body),
    ]);
  }
}

const createModuleLevelLiveSwitchError = (location: string) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Error',
    whatHappened:
      'A module-level t`...` call cannot update during live locale switching',
    why: "delivery: 'splice' updates chunk slot arrays in place without reloading the page, so a string evaluated once at module load keeps its initial language",
    fix: 'Evaluate the static t`...` tag during render or inside a function called at render time',
    details: location,
  });

/**
 * Tagged template hash injection pass — injects `$_hash` into statically
 * analyzable tagged templates (t`...`). Each template is hashed and rewritten
 * in the same visit, so this pass needs no collection counters. With
 * `precomputeMessages`, a static t template is replaced by a call that
 * passes its precomputed message. `findPrecompute` decides that where the
 * option is left out: it is asked once, at the file's first static t
 * template, since every file that imports a GT entry runs this pass.
 */
export function taggedTemplateHashInjectionPass(
  state: TransformState,
  findPrecompute?: () => boolean
): TraverseOptions {
  // A build with chunk translations splits t templates by chunk; m() renders
  // a msg away from its call site, so its translation stays unsplit
  const onHash = state.settings.chunkTranslations
    ? (hash: string, isMsg: boolean, tree: MessageTree) => {
        if (!isMsg) return recordChunkHash(hash, state, tree);
        keepUnsplit(hash, state);
        return hash;
      }
    : undefined;
  // A build with hash minification keeps what a template hashed at runtime can read
  const onRuntimeTree = state.settings.chunkTranslations?.runtimeReaders
    ? (tree: MessageTree | undefined) => recordRuntimeReader(tree, state)
    : undefined;
  const splices = state.settings.spliceTranslations !== undefined;
  const onSpliceSlot = splices
    ? (hash: string, tree: MessageTree) =>
        recordSpliceSlot(state, hash, 'tree', tree)
    : undefined;
  const onUnspliced = splices
    ? (reason: string) => recordUnsplicedSite(state, reason)
    : undefined;
  const onModuleLevelCall = splices
    ? (node: t.TaggedTemplateExpression) => {
        const filename = state.settings.filename ?? '<unknown>';
        const location = createErrorLocation(node)
          .replace('{filename}', filename)
          .trim();
        throw new InvalidLibraryUsageError(
          createModuleLevelLiveSwitchError(location)
        );
      }
    : undefined;
  const subscribedComponents = new WeakSet<t.Function>();
  const localeHookIds = new Map<string, t.Identifier>();
  const onImportedTSpliced = splices
    ? (path: NodePath<t.TaggedTemplateExpression>, importSource: string) => {
        subscribeComponentToLiveSwitch(
          path,
          importSource,
          subscribedComponents,
          localeHookIds
        );
      }
    : undefined;
  let found: boolean | undefined;
  const precompute = splices
    ? () => true
    : findPrecompute
      ? () => (found ??= findPrecompute())
      : () => state.settings.precomputeMessages;
  return {
    TaggedTemplateExpression(path) {
      if (
        injectTaggedTemplateHash(
          path,
          onHash,
          precompute,
          onRuntimeTree,
          onSpliceSlot,
          onUnspliced,
          onModuleLevelCall,
          onImportedTSpliced
        )
      ) {
        state.statistics.taggedTemplateHashInjectionsCount += 1;
      }
    },
  };
}

/** Whether a file imports a message helper source, so the pass can be skipped. */
export function importsMessageSource(ast: t.File): boolean {
  return ast.program.body.some(
    (statement) =>
      t.isImportDeclaration(statement) &&
      isGTMessageImportSource(statement.source.value)
  );
}

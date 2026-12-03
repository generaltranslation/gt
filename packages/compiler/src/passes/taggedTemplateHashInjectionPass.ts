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
const SYNC_CALLBACK_METHODS = new Set([
  'map',
  'flatMap',
  'filter',
  'reduce',
  'reduceRight',
  'find',
  'findIndex',
  'some',
  'every',
  'forEach',
  'from',
]);
const EVENT_HANDLER_PROP = /^on[A-Z]/;
const COMPONENT_OR_HOOK_NAME = /^(?:[A-Z]|use[A-Z])/;

type ComponentSubscription = {
  component: NodePath<t.Function>;
  importSource: string;
  localeId: t.Identifier;
  enableI18nId: t.Identifier;
  lowerParamsFrom?: number;
};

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

function getStaticPropertyKey(
  key: t.Expression | t.PrivateName,
  computed: boolean
): string | undefined {
  if (computed) return undefined;
  if (t.isIdentifier(key)) return key.name;
  if (t.isStringLiteral(key)) return key.value;
  return undefined;
}

function unwrapParent(fnPath: NodePath<t.Function>): {
  node: t.Node;
  parent: NodePath | null;
} {
  let child: NodePath = fnPath;
  let parent = fnPath.parentPath;
  while (
    parent &&
    (parent.isParenthesizedExpression() ||
      parent.isTSAsExpression() ||
      parent.isTSSatisfiesExpression() ||
      parent.isTSTypeAssertion() ||
      parent.isTSNonNullExpression())
  ) {
    child = parent;
    parent = parent.parentPath;
  }
  return { node: child.node, parent };
}

function isReactComponentWrapperCall(calleePath: NodePath): boolean {
  const callee = calleePath.node;
  if (t.isIdentifier(callee)) {
    const binding = calleePath.scope.getBinding(callee.name);
    if (
      binding?.path.isImportSpecifier() &&
      binding.path.parentPath.isImportDeclaration() &&
      binding.path.parentPath.node.source.value === 'react'
    ) {
      const imported = binding.path.node.imported;
      const importedName = t.isIdentifier(imported)
        ? imported.name
        : imported.value;
      return REACT_COMPONENT_WRAPPERS.has(importedName);
    }
    return false;
  }
  if (
    t.isMemberExpression(callee) &&
    !callee.computed &&
    t.isIdentifier(callee.property) &&
    REACT_COMPONENT_WRAPPERS.has(callee.property.name) &&
    t.isIdentifier(callee.object)
  ) {
    const objBinding = calleePath.scope.getBinding(callee.object.name);
    if (!objBinding) return callee.object.name === 'React';
    return (
      (objBinding.path.isImportDefaultSpecifier() ||
        objBinding.path.isImportNamespaceSpecifier()) &&
      objBinding.path.parentPath.isImportDeclaration() &&
      objBinding.path.parentPath.node.source.value === 'react'
    );
  }
  return false;
}

function containsJsx(node: t.Node | null | undefined): boolean {
  if (!node) return false;
  if (t.isJSXElement(node) || t.isJSXFragment(node)) return true;
  if (t.isFunction(node) || t.isClass(node)) return false;
  for (const key of t.VISITOR_KEYS[node.type] ?? []) {
    const child = (node as unknown as Record<string, unknown>)[key];
    if (Array.isArray(child)) {
      for (const item of child) {
        if (item && typeof item === 'object' && 'type' in item) {
          if (containsJsx(item as t.Node)) return true;
        }
      }
    } else if (child && typeof child === 'object' && 'type' in child) {
      if (containsJsx(child as t.Node)) return true;
    }
  }
  return false;
}

function containsJsxReturn(body: t.BlockStatement | t.Expression): boolean {
  if (!t.isBlockStatement(body)) return containsJsx(body);
  let found = false;
  const walk = (node: t.Node | null | undefined) => {
    if (!node || found) return;
    if (t.isFunction(node) || t.isClass(node)) return;
    if (t.isReturnStatement(node)) {
      if (containsJsx(node.argument)) found = true;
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
  if (fnPath.isClassMethod() || fnPath.isClassPrivateMethod()) {
    return false;
  }
  if (fnPath.isObjectMethod()) {
    if (fnPath.node.kind !== 'method') return false;
    const propName = getStaticPropertyKey(
      fnPath.node.key,
      fnPath.node.computed
    );
    return propName !== undefined && COMPONENT_OR_HOOK_NAME.test(propName);
  }
  const { node, parent } = unwrapParent(fnPath);
  if (
    parent?.isCallExpression() &&
    parent.node.arguments[0] === node &&
    isReactComponentWrapperCall(parent.get('callee') as NodePath)
  ) {
    return true;
  }
  if (
    (fnPath.isFunctionDeclaration() || fnPath.isFunctionExpression()) &&
    fnPath.node.id &&
    COMPONENT_OR_HOOK_NAME.test(fnPath.node.id.name)
  ) {
    return true;
  }
  if (
    parent?.isVariableDeclarator() &&
    parent.node.init === node &&
    t.isIdentifier(parent.node.id)
  ) {
    return COMPONENT_OR_HOOK_NAME.test(parent.node.id.name);
  }
  if (parent?.isObjectProperty() && parent.node.value === node) {
    const propName = getStaticPropertyKey(
      parent.node.key,
      parent.node.computed
    );
    if (propName !== undefined) return COMPONENT_OR_HOOK_NAME.test(propName);
  }
  if (parent?.isExportDefaultDeclaration()) {
    return containsJsxReturn(fnPath.node.body);
  }
  return false;
}

function findEnclosingReactComponent(
  path: NodePath<t.TaggedTemplateExpression>
): { component: NodePath<t.Function>; paramIndex?: number } | undefined {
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
      if (isReactFunctionComponent(cur)) {
        return {
          component: cur,
          paramIndex:
            prev.listKey === 'params' && typeof prev.key === 'number'
              ? prev.key
              : undefined,
        };
      }
      if (cur.node.async || cur.node.generator) return undefined;
      if (!insideJsx) {
        const parent = cur.parentPath;
        const calleeName = parent?.isCallExpression()
          ? getCalleeName(parent.node.callee)
          : undefined;
        const isSyncCallback =
          calleeName !== undefined && SYNC_CALLBACK_METHODS.has(calleeName);
        const inInlineJsx =
          parent?.isCallExpression() &&
          parent.findParent(
            (p) =>
              p.isJSXExpressionContainer() ||
              p.isJSXElement() ||
              p.isJSXFragment()
          ) !== null;
        if (!isSyncCallback && !inInlineJsx) return undefined;
      }
    }
    prev = cur;
  }
  return undefined;
}

function recordComponentSubscription(
  path: NodePath<t.TaggedTemplateExpression>,
  importSource: string,
  subscriptions: Map<t.Function, ComponentSubscription>
): { localeId: t.Identifier; enableI18nId: t.Identifier } | undefined {
  if (!REACT_HOOK_SOURCES.has(importSource)) return undefined;
  const enclosing = findEnclosingReactComponent(path);
  if (!enclosing) return undefined;
  const { component, paramIndex } = enclosing;
  let sub = subscriptions.get(component.node);
  if (!sub) {
    sub = {
      component,
      importSource,
      localeId: component.scope.generateUidIdentifier('gtLocale'),
      enableI18nId: component.scope.generateUidIdentifier('gtEnableI18n'),
    };
    subscriptions.set(component.node, sub);
  }
  if (paramIndex !== undefined) {
    sub.lowerParamsFrom =
      sub.lowerParamsFrom === undefined
        ? paramIndex
        : Math.min(sub.lowerParamsFrom, paramIndex);
  }
  return {
    localeId: sub.localeId,
    enableI18nId: sub.enableI18nId,
  };
}

function lowerDefaultParams(
  component: NodePath<t.Function>,
  fromIndex: number
): t.Statement[] {
  const lowered: t.Statement[] = [];
  const params = component.node.params;
  for (let i = fromIndex; i < params.length; i++) {
    const param = params[i];
    if (t.isRestElement(param) || t.isTSParameterProperty(param)) break;
    const tempId = component.scope.generateUidIdentifier('gtParam');
    if (t.isAssignmentPattern(param)) {
      const left = param.left;
      if (
        'typeAnnotation' in left &&
        (t.isTSTypeAnnotation(left.typeAnnotation) ||
          t.isTypeAnnotation(left.typeAnnotation))
      ) {
        tempId.typeAnnotation = left.typeAnnotation;
        left.typeAnnotation = null;
        tempId.optional = true;
      }
      params[i] = tempId;
      lowered.push(
        t.variableDeclaration('let', [
          t.variableDeclarator(
            left,
            t.conditionalExpression(
              t.binaryExpression(
                '===',
                t.identifier(tempId.name),
                t.identifier('undefined')
              ),
              param.right,
              t.identifier(tempId.name)
            )
          ),
        ])
      );
    } else {
      if ('typeAnnotation' in param && param.typeAnnotation) {
        tempId.typeAnnotation = param.typeAnnotation;
        param.typeAnnotation = null;
      }
      params[i] = tempId;
      lowered.push(
        t.variableDeclaration('let', [
          t.variableDeclarator(param, t.identifier(tempId.name)),
        ])
      );
    }
  }
  return lowered;
}

function applyComponentSubscriptions(
  program: NodePath<t.Program>,
  subscriptions: Map<t.Function, ComponentSubscription>
): void {
  if (subscriptions.size === 0) return;
  const hookImports = new Map<
    string,
    { useLocaleId: t.Identifier; useEnableI18nId: t.Identifier }
  >();
  for (const {
    component,
    importSource,
    localeId,
    enableI18nId,
    lowerParamsFrom,
  } of subscriptions.values()) {
    let hooks = hookImports.get(importSource);
    if (!hooks) {
      hooks = {
        useLocaleId: program.scope.generateUidIdentifier('gtUseLocale'),
        useEnableI18nId: program.scope.generateUidIdentifier('gtUseEnableI18n'),
      };
      hookImports.set(importSource, hooks);
      program.unshiftContainer(
        'body',
        t.importDeclaration(
          [
            t.importSpecifier(hooks.useLocaleId, t.identifier('useLocale')),
            t.importSpecifier(
              hooks.useEnableI18nId,
              t.identifier('useEnableI18n')
            ),
          ],
          t.stringLiteral(importSource)
        )
      );
    }
    const decl = t.variableDeclaration('const', [
      t.variableDeclarator(
        localeId,
        t.callExpression(t.identifier(hooks.useLocaleId.name), [])
      ),
      t.variableDeclarator(
        enableI18nId,
        t.callExpression(t.identifier(hooks.useEnableI18nId.name), [])
      ),
    ]);
    const paramDecls =
      lowerParamsFrom !== undefined
        ? lowerDefaultParams(component, lowerParamsFrom)
        : [];
    const prologue: t.Statement[] = [decl, ...paramDecls];
    if (t.isBlockStatement(component.node.body)) {
      component.node.body.body.unshift(...prologue);
    } else {
      component.node.body = t.blockStatement([
        ...prologue,
        t.returnStatement(component.node.body),
      ]);
    }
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
  const subscriptions = new Map<t.Function, ComponentSubscription>();
  const onImportedTSpliced = splices
    ? (path: NodePath<t.TaggedTemplateExpression>, importSource: string) =>
        recordComponentSubscription(path, importSource, subscriptions)
    : undefined;
  let found: boolean | undefined;
  const precompute = splices
    ? () => true
    : findPrecompute
      ? () => (found ??= findPrecompute())
      : () => state.settings.precomputeMessages;
  return {
    Program: {
      exit(programPath) {
        applyComponentSubscriptions(programPath, subscriptions);
      },
    },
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

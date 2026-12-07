import { NodePath, Binding } from '@babel/traverse';
import * as t from '@babel/types';
import {
  INLINE_TRANSLATION_HOOK,
  INLINE_TRANSLATION_HOOK_ASYNC,
  INLINE_MESSAGE_HOOK,
  INLINE_MESSAGE_HOOK_ASYNC,
  STRING_REGISTRATION_FUNCS,
  T_GLOBAL_REGISTRATION_FUNCTION_MARKER,
} from './constants.js';
import {
  warnAsyncUseGT,
  warnSyncGetGT,
  warnUnresolvedImportSync,
} from '../../../console/index.js';

import traverseModule from '@babel/traverse';
// Handle CommonJS/ESM interop
const traverse = traverseModule.default || traverseModule;

import fs from 'node:fs';
import { parse } from '@babel/parser';
import type {
  ParsingConfig,
  ParsingState,
  ParsingOutput,
} from './stringParsing/types.js';
import { resolveImportPath } from './resolveImportPath.js';
import { buildImportMap } from './buildImportMap.js';
import { processTranslationCall } from './stringParsing/processTranslationCall/index.js';
import { processTaggedTemplateCall } from './stringParsing/processTaggedTemplateCall/index.js';

/**
 * Cache for resolved import paths to avoid redundant I/O operations.
 * Key: `${currentFile}::${importPath}`
 * Value: resolved absolute path or null
 */
const resolveImportPathCache = new Map<string, string | null>();

/**
 * Cache for processed functions to avoid re-parsing the same files.
 * Key: `${filePath}::${functionName}::${argIndex}::${settingsKey(config)}`
 * Value: boolean indicating whether the function was found and processed
 */
const processFunctionCache = new Map<string, boolean>();

/**
 * Clears all caches. Useful for testing or when file system changes.
 */
export function clearParsingCaches(): void {
  resolveImportPathCache.clear();
  processFunctionCache.clear();
}

/** Array methods that call their first argument with each element. */
const ARRAY_CALLBACK = /^(map|flatMap|forEach|filter|find|some|every)$/;

/** Expressions that evaluate to their `expression`, such as `x as const`. */
const WRAPPER = /^(TSAs|TSSatisfies|TSNonNull|Parenthesized)Expression$/;

/** Bounds that stop following a pathological file silently instead of overflowing the stack. */
const MAX_DEPTH = 200;
const MAX_STEPS = 100_000;

/** A function being followed, the call or JSX element that passed `t` into it, and its caller's frame. */
type Frame = { fn: t.Node; site?: NodePath; parent?: Frame; key: string };

/** One `t` followed through one file, with the states already followed. */
class Flow {
  seen = new Set<string>();
  depth = 0;
  steps = 0;
  constructor(
    readonly config: ParsingConfig,
    readonly output: ParsingOutput,
    readonly importMap: Map<string, string>
  ) {}
}

/** What resolving a value needs: the current frame and the values already resolved. */
type Trace = { frame?: Frame; flow: Flow; values: Map<string, NodePath[]> };

const nodeIds = new WeakMap<t.Node, number>();
let nodeCount = 0;
const nodeId = (node?: t.Node): number =>
  !node
    ? 0
    : (nodeIds.get(node) ?? (nodeIds.set(node, ++nodeCount), nodeCount));

/**
 * The distinct values under `key`, computed once per trace. A key met again while
 * it is computed contributes nothing, so every cycle of lookups ends.
 */
function memo(trace: Trace, key: string, compute: () => NodePath[]) {
  const { values, flow } = trace;
  const bounded = flow.depth > MAX_DEPTH || flow.steps > MAX_STEPS;
  if (values.has(key) || bounded) return values.get(key) ?? [];
  values.set(key, []);
  flow.depth++;
  const found = [...new Map(compute().map((v) => [v.node, v])).values()];
  flow.steps += found.length;
  flow.depth--;
  values.set(key, found);
  return found;
}

/** The frame of `fn` on the current path, if `t` was passed into it. */
function frameOf(frame: Frame | undefined, fn: t.Node): Frame | undefined {
  while (frame && frame.fn !== fn) frame = frame.parent;
  return frame;
}

/** The static name of a property key, or undefined for a computed one. */
function keyName(key: t.Node, computed: boolean): string | undefined {
  if (!computed && (t.isIdentifier(key) || t.isJSXIdentifier(key))) {
    return key.name;
  }
  if (t.isStringLiteral(key)) return key.value;
  if (t.isNumericLiteral(key)) return String(key.value);
  return undefined;
}

/** The property keys from the root of `pattern` down to the identifier `name`. */
function keysTo(pattern: t.Node, name: string): string[] | undefined {
  if (t.isAssignmentPattern(pattern)) return keysTo(pattern.left, name);
  if (t.isIdentifier(pattern)) return pattern.name === name ? [] : undefined;
  if (!t.isObjectPattern(pattern)) return undefined;
  for (const prop of pattern.properties) {
    if (!t.isObjectProperty(prop)) continue;
    const key = keyName(prop.key, prop.computed);
    const rest = keysTo(prop.value, name);
    if (key !== undefined && rest) return [key, ...rest];
  }
  return undefined;
}

/** The binding of a function's name, so its calls can be found. */
function functionNameBinding(fn: NodePath): Binding | undefined {
  const id = fn.isFunctionDeclaration()
    ? fn.node.id
    : t.isVariableDeclarator(fn.parent)
      ? fn.parent.id
      : null;
  return t.isIdentifier(id)
    ? fn.parentPath!.scope.getBinding(id.name)
    : undefined;
}

/**
 * The values at property path `keys` of the given objects, arrays and JSX props,
 * where an undefined key stands for every property.
 */
function propertyValues(
  objects: NodePath[],
  keys: (string | undefined)[],
  trace: Trace
): NodePath[] {
  if (keys.length !== 1) {
    return keys.reduce<NodePath[]>(
      (values, key) => propertyValues(values, [key], trace),
      objects
    );
  }
  const [key] = keys;
  const spread = (el: NodePath, k: string | undefined) =>
    memo(trace, `${nodeId(el.node)}.${k ?? '\0'}`, () =>
      propertyValues(
        resolveValues(el.get('argument') as NodePath, trace),
        [k],
        trace
      )
    );
  return objects.flatMap((obj) => {
    if (obj.isArrayExpression()) {
      const elements = obj.get('elements');
      // A spread up to the index may shift it, by any number of elements
      const shifted = elements
        .slice(0, Number(key) + 1)
        .some((el) => el.isSpreadElement());
      const items =
        key === undefined || shifted ? elements : [elements[Number(key)]];
      return items.flatMap((el) =>
        el?.isSpreadElement()
          ? spread(el, undefined)
          : el?.isExpression()
            ? resolveValues(el, trace)
            : []
      );
    }
    if (obj.isJSXOpeningElement()) {
      return obj
        .get('attributes')
        .flatMap((attr) =>
          attr.isJSXSpreadAttribute()
            ? spread(attr, key)
            : t.isJSXAttribute(attr.node) &&
                (key === undefined || attr.node.name.name === key) &&
                t.isJSXExpressionContainer(attr.node.value)
              ? resolveValues(attr.get('value.expression') as NodePath, trace)
              : []
        );
    }
    if (!obj.isObjectExpression()) return [];
    return obj.get('properties').flatMap((prop) => {
      if (!prop.isObjectProperty() && !prop.isObjectMethod()) return [];
      const name = keyName(prop.node.key, prop.node.computed);
      if (key !== undefined && name !== key) return [];
      return prop.isObjectProperty()
        ? resolveValues(prop.get('value') as NodePath, trace)
        : [prop];
    });
  });
}

/**
 * The values a parameter receives: at the call that passed `t` into its
 * function, or else at every call of the function in this file.
 */
function parameterValues(binding: Binding, trace: Trace): NodePath[] {
  const fn = binding.path.parentPath;
  if (!fn?.isFunction()) return [];
  const index = (fn.node.params as t.Node[]).indexOf(binding.path.node);
  const keys = keysTo(binding.path.node, binding.identifier.name);
  if (index < 0 || !keys) return [];
  const argumentValues = (site: NodePath): NodePath[] => {
    if (site.isJSXOpeningElement()) {
      return index === 0 ? propertyValues([site], keys, trace) : [];
    }
    const arg = (site as NodePath<t.CallExpression>).get('arguments')[index];
    return arg ? propertyValues(resolveValues(arg, trace), keys, trace) : [];
  };
  const entered = frameOf(trace.frame, fn.node)?.site;
  if (entered) return argumentValues(entered);
  const uses = [fn, ...(functionNameBinding(fn)?.referencePaths ?? [])];
  return uses.flatMap((use) => {
    const site = use.parentPath!;
    const callee = site.get('callee') as NodePath;
    if (site.isJSXOpeningElement() || callee.node === use.node) {
      return argumentValues(site);
    }
    // An array callback: items.map(render)
    return index === 0 &&
      callee.isMemberExpression() &&
      (site.node as t.CallExpression).arguments[0] === use.node &&
      ARRAY_CALLBACK.test(
        keyName(callee.node.property, callee.node.computed) ?? ''
      )
      ? propertyValues(
          resolveValues(callee.get('object'), trace),
          [undefined, ...keys],
          trace
        )
      : [];
  });
}

/** The functions, objects, arrays and JSX props an expression can evaluate to, found in this file. */
function resolveValues(path: NodePath, trace: Trace): NodePath[] {
  return memo(trace, String(nodeId(path.node)), () => valuesOf(path, trace));
}

/** Follows variables, property access, array callbacks, for-of loops and parameters. */
function valuesOf(path: NodePath, trace: Trace): NodePath[] {
  if (WRAPPER.test(path.type)) {
    return resolveValues(path.get('expression') as NodePath, trace);
  }
  if (
    path.isFunction() ||
    path.isObjectExpression() ||
    path.isArrayExpression()
  ) {
    return [path];
  }
  if (
    path.isMemberExpression() ||
    path.isOptionalMemberExpression() ||
    path.isJSXMemberExpression()
  ) {
    const key = keyName(
      path.node.property,
      'computed' in path.node && path.node.computed
    );
    const object = resolveValues(path.get('object') as NodePath, trace);
    return propertyValues(object, [key], trace);
  }
  // Intrinsic tags such as <button> do not refer to a binding
  if (!path.isReferencedIdentifier()) return [];
  const binding = path.scope.getBinding(path.node.name);
  if (!binding) return [];
  if (binding.kind === 'param') return parameterValues(binding, trace);
  const declarator = binding.path;
  if (declarator.isFunctionDeclaration()) return [declarator];
  if (!declarator.isVariableDeclarator()) return [];
  const keys = keysTo(declarator.node.id, binding.identifier.name);
  const init = declarator.get('init');
  const loop = declarator.parentPath.parentPath;
  if (!keys) return [];
  if (init.node) {
    return propertyValues(resolveValues(init as NodePath, trace), keys, trace);
  }
  const items =
    loop?.isForOfStatement() && resolveValues(loop.get('right'), trace);
  return items ? propertyValues(items, [undefined, ...keys], trace) : [];
}

/**
 * Handles how translation callbacks are used within code.
 * This covers both direct translation calls (gt('hello')) and prop drilling
 * where the translation callback is passed to other functions (getData(gt)).
 * Follows the value that holds it, at property `keys` (the callback itself when
 * empty), through this file; each (node, keys, frames) state is followed once.
 */
function handleFunctionCall(
  tPath: NodePath,
  keys: string[],
  frame: Frame | undefined,
  flow: Flow
): void {
  const { config, output, seen } = flow;
  const parent = tPath.parentPath;
  const visit = `${nodeId(tPath.node)}:${keys.join('\0')}:${frame?.key ?? ''}`;
  const bounded = flow.steps > MAX_STEPS || flow.depth > MAX_DEPTH;
  if (!parent || bounded || seen.has(visit)) return;
  seen.add(visit);
  flow.steps++;
  flow.depth++;
  const enter = (site: NodePath, argIndex: number, keys: string[]) => {
    const callee = site.get(site.isJSXOpeningElement() ? 'name' : 'callee');
    const functions = resolveValues(callee as NodePath, {
      frame,
      flow,
      values: new Map(),
    }).filter((fn): fn is NodePath<t.Function> => fn.isFunction());
    for (const fn of functions) {
      // A function already on the current path is not entered again
      const param = fn.get('params')[argIndex];
      if (!param || frameOf(frame, fn.node)) continue;
      const key = `${frame?.key ?? ''},${nodeId(site.node)}.${nodeId(fn.node)}`;
      const entered = { fn: fn.node, site, parent: frame, key };
      followPattern(param, keys, entered, flow);
    }
    return functions.length;
  };
  if (
    keys.length === 0 &&
    tPath.parent.type === 'CallExpression' &&
    tPath.parent.callee === tPath.node
  ) {
    // Direct translation call: t('hello')
    processTranslationCall(tPath, config, output);
  } else if (
    keys.length === 0 &&
    !config.ignoreTaggedTemplates &&
    tPath.parent.type === 'TaggedTemplateExpression' &&
    tPath.parent.tag === tPath.node
  ) {
    // Tagged template: t`hello ${name}`
    processTaggedTemplateCall(tPath, config, output);
  } else if (
    (tPath.parent.type === 'CallExpression' ||
      tPath.parent.type === 'OptionalCallExpression') &&
    t.isExpression(tPath.node) &&
    tPath.parent.arguments.includes(tPath.node)
  ) {
    // Parameter passed to another function: getData(t), labels[kind](t)
    const argIndex = tPath.parent.arguments.indexOf(tPath.node);
    const callee = tPath.parent.callee;
    const found = enter(parent, argIndex, keys);
    if (t.isIdentifier(callee) && found === 0 && keys.length === 0) {
      const state = { visited: new Set<string>(), importMap: flow.importMap };
      // If not found locally, check if it's an imported function
      if (state.importMap.has(callee.name)) {
        const importPath = state.importMap.get(callee.name)!;
        const resolvedPath = resolveImportPath(
          config.file,
          importPath,
          config.parsingOptions,
          resolveImportPathCache
        );

        if (resolvedPath) {
          processFunctionInFile(
            resolvedPath,
            callee.name,
            argIndex,
            config,
            state,
            output
          );
        } else {
          output.warnings.add(
            warnUnresolvedImportSync(
              config.file,
              callee.name,
              importPath,
              tPath.node.loc
                ? `${tPath.node.loc.start.line}:${tPath.node.loc.start.column}`
                : undefined
            )
          );
        }
      }
    }
  } else if (
    parent.isJSXSpreadAttribute() ||
    parent.parentPath?.isJSXAttribute()
  ) {
    // Props of a component in this file: <Field t={t} />, <Field {...props} />
    const element = parent.findParent((p) => p.isJSXOpeningElement())!;
    const name = t.isJSXAttribute(parent.parent)
      ? keyName(parent.parent.name, false)
      : undefined;
    enter(element, 0, name === undefined ? keys : [name, ...keys]);
  } else if (parent.isAwaitExpression() || WRAPPER.test(parent.type)) {
    // Awaited getGT() or x as const
    handleFunctionCall(parent, keys, frame, flow);
  } else if (parent.isObjectProperty() && parent.node.value === tPath.node) {
    // A field of an object: { t } or { t: useGT() }
    const key = keyName(parent.node.key, parent.node.computed);
    if (key !== undefined) {
      handleFunctionCall(parent.parentPath, [key, ...keys], frame, flow);
    }
  } else if (
    keys.length > 0 &&
    (parent.isMemberExpression() || parent.isOptionalMemberExpression()) &&
    parent.node.object === tPath.node &&
    keyName(parent.node.property, parent.node.computed) === keys[0]
  ) {
    // A field read from an object that carries it: form.t
    handleFunctionCall(parent, keys.slice(1), frame, flow);
  } else if (parent.isVariableDeclarator() && parent.node.init === tPath.node) {
    // Stored in a variable: const a = t, const { t } = useForm()
    followPattern(parent.get('id'), keys, frame, flow);
  } else if (
    parent.isReturnStatement() ||
    (parent.isArrowFunctionExpression() && parent.node.body === tPath.node)
  ) {
    // Returned from a function in this file: back to the call that passed t
    // into it, or else to every call of it; an imported function returns nothing
    const fn = tPath.getFunctionParent();
    const entered = fn && frameOf(frame, fn.node);
    if (entered?.site) {
      handleFunctionCall(entered.site, keys, entered.parent, flow);
    } else if (fn && !entered) {
      for (const ref of functionNameBinding(fn)?.referencePaths ?? []) {
        const call = ref.parentPath;
        if (call?.isCallExpression() && call.node.callee === ref.node) {
          handleFunctionCall(call, keys, frame, flow);
        }
      }
    }
  }
  flow.depth--;
}

/**
 * Follows the binding that a parameter or declaration pattern gives to the value at
 * `keys`, e.g. t in (t) => ..., ({ t }) => ... or const { t: translate } = useForm().
 */
function followPattern(
  pattern: NodePath,
  keys: string[],
  frame: Frame | undefined,
  flow: Flow
): void {
  for (const name of Object.keys(pattern.getBindingIdentifiers())) {
    const path = keysTo(pattern.node, name);
    if (!path?.every((key, i) => key === keys[i])) continue;
    for (const ref of pattern.scope.getBinding(name)?.referencePaths ?? []) {
      handleFunctionCall(ref, keys.slice(path.length), frame, flow);
    }
  }
}

/**
 * The settings that change what a function's translation callback yields, so
 * callers with different ones, e.g. useGT and useMessages, are each processed.
 */
function settingsKey(config: ParsingConfig): string {
  return [
    config.ignoreInlineMetadata,
    config.ignoreDynamicContent,
    config.ignoreInvalidIcu,
    config.ignoreInlineListContent,
    config.ignoreTaggedTemplates,
    config.autoderiveMethod,
  ].join(',');
}

/**
 * Searches for a specific user-defined function in a file and analyzes how a translation callback
 * parameter (at argIndex position) is used within that function.
 *
 * Handles multiple function declaration patterns:
 * - function getInfo(t) { ... }
 * - export function getInfo(t) { ... }
 * - const getInfo = (t) => { ... }
 *
 * If the function is not found in the file, follows re-exports (export * from './other')
 */
function processFunctionInFile(
  filePath: string,
  functionName: string,
  argIndex: number,
  config: ParsingConfig,
  state: ParsingState,
  output: ParsingOutput
): void {
  // Check cache first to avoid redundant parsing
  const cacheKey = `${filePath}::${functionName}::${argIndex}::${settingsKey(config)}`;
  if (processFunctionCache.has(cacheKey)) {
    return;
  }

  // Prevent infinite loops from circular re-exports
  if (state.visited.has(filePath)) {
    return;
  }
  state.visited.add(filePath);

  try {
    const code = fs.readFileSync(filePath, 'utf8');
    const ast = parse(code, {
      sourceType: 'module',
      plugins: ['jsx', 'typescript'],
    });

    let found = false;
    const reExports: string[] = [];
    // Fresh flow per cross-file parse — node identity is only stable within a single parse.
    // Cross-file cycles are already guarded by processFunctionCache above.
    const enter = (fn: NodePath<t.Function>) => {
      found = true;
      // Update config.file so relative imports in the target file resolve correctly
      const importMap = buildImportMap(fn.scope.getProgramParent().path);
      const flow = new Flow({ ...config, file: filePath }, output, importMap);
      const param = fn.get('params')[argIndex];
      if (param) followPattern(param, [], { fn: fn.node, key: '' }, flow);
    };

    traverse(ast, {
      // Handle function declarations: function getInfo(t) { ... }
      FunctionDeclaration(path) {
        if (path.node.id?.name === functionName) enter(path);
      },
      // Handle variable declarations: const getInfo = (t) => { ... }
      VariableDeclarator(path) {
        if (
          t.isIdentifier(path.node.id) &&
          path.node.id.name === functionName &&
          path.node.init &&
          (t.isArrowFunctionExpression(path.node.init) ||
            t.isFunctionExpression(path.node.init))
        ) {
          enter(path.get('init') as NodePath<t.Function>);
        }
      },
      // Collect re-exports: export * from './other'
      ExportAllDeclaration(path) {
        if (t.isStringLiteral(path.node.source)) {
          reExports.push(path.node.source.value);
        }
      },
      // Collect named re-exports: export { foo } from './other'
      ExportNamedDeclaration(path) {
        if (path.node.source && t.isStringLiteral(path.node.source)) {
          // Check if this export includes our function
          const exportsFunction = path.node.specifiers.some((spec) => {
            if (t.isExportSpecifier(spec)) {
              const exportedName = t.isIdentifier(spec.exported)
                ? spec.exported.name
                : spec.exported.value;
              return exportedName === functionName;
            }
            return false;
          });
          if (exportsFunction) {
            reExports.push(path.node.source.value);
          }
        }
      },
    });

    // If function not found, follow re-exports
    if (!found && reExports.length > 0) {
      for (const reExportPath of reExports) {
        const resolvedPath = resolveImportPath(
          filePath,
          reExportPath,
          config.parsingOptions,
          resolveImportPathCache
        );
        if (resolvedPath) {
          processFunctionInFile(
            resolvedPath,
            functionName,
            argIndex,
            config,
            state,
            output
          );
        }
      }
    }

    // Mark this function search as processed in the cache
    processFunctionCache.set(cacheKey, found);
  } catch {
    // Silently skip files that can't be parsed or accessed
    // Still mark as processed to avoid retrying failed parses
    processFunctionCache.set(cacheKey, false);
  }
}

/**
 * Main entry point for parsing translation strings from useGT() and getGT() calls.
 *
 * Supports complex patterns including:
 * 1. Direct calls: const gt = useGT(); gt('hello');
 * 2. Translation callback prop drilling: const gt = useGT(); getInfo(gt); where getInfo uses gt() internally
 * 3. Cross-file function calls: imported functions that receive the translation callback as a parameter
 *
 * Example flow:
 * - const gt = useGT();
 * - const { home } = getInfo(gt); // getInfo is imported from './constants'
 * - This will parse constants.ts to find translation calls within getInfo function
 */
export function parseStrings(
  importName: string,
  originalName: string,
  path: NodePath,
  config: ParsingConfig,
  output: ParsingOutput
): void {
  // Handle global t macro directly — path is already the tag identifier
  // NOTE: if we decide to add support for a global t() function in addition to the macro,
  // then we need to add support for skipDeriveInvocation here
  if (originalName === T_GLOBAL_REGISTRATION_FUNCTION_MARKER) {
    if (!config.ignoreGlobalTaggedTemplates) {
      processTaggedTemplateCall(
        path,
        {
          ...config,
          autoderiveMethod:
            config.autoderiveMethod === 'AUTO'
              ? 'DISABLED'
              : config.autoderiveMethod,
        },
        output
      );
    }
    return;
  }

  // First, collect all imports in this file to track cross-file function calls
  const importMap = buildImportMap(path.scope.getProgramParent().path);

  const referencePaths = path.scope.bindings[importName]?.referencePaths || [];

  for (const refPath of referencePaths) {
    // Handle msg(), t() calls directly without variable assignment
    if (
      STRING_REGISTRATION_FUNCS.includes(
        originalName as (typeof STRING_REGISTRATION_FUNCS)[number]
      )
    ) {
      const stringRegistrationConfig: ParsingConfig = {
        parsingOptions: config.parsingOptions,
        file: config.file,
        ignoreInlineMetadata: false,
        ignoreDynamicContent: false,
        ignoreInvalidIcu: false,
        ignoreInlineListContent: false,
        includeSourceCodeContext: config.includeSourceCodeContext,
        ignoreTaggedTemplates: false,
        ignoreGlobalTaggedTemplates: false,
        // User configurable, otherwise default to AUTO
        autoderiveMethod:
          config.autoderiveMethod === 'AUTO'
            ? 'DISABLED'
            : config.autoderiveMethod,
      };

      // Check if this is a direct call to msg('string') or t('string')
      if (
        refPath.parent.type === 'CallExpression' &&
        refPath.parent.callee === refPath.node
      ) {
        /**
         * CASE: Autoderive t() and msg() function
         * The t() function, will treat variable content as if it was marked for derivation
         * without explicit calls to derive().
         *
         * @example
         * const derivedValue = 'John';
         * const interpolatedValue = "Ernest"
         * t(
         *   "Hello, " + derivedValue + "! My name is {interpolatedValue}",
         *   { interpolatedValue }
         * );
         * // "Hello, John! My name is {interpolatedValue}"
         */
        processTranslationCall(
          refPath,
          config.autoderiveMethod === 'AUTO'
            ? {
                ...stringRegistrationConfig,
                autoderiveMethod: 'ENABLED',
              }
            : stringRegistrationConfig,
          output
        );
      } else if (
        !stringRegistrationConfig.ignoreTaggedTemplates &&
        refPath.parent.type === 'TaggedTemplateExpression' &&
        refPath.parent.tag === refPath.node
      ) {
        // Tagged template: t`hello ${name}`
        processTaggedTemplateCall(refPath, stringRegistrationConfig, output);
      }
      continue;
    }

    // Handle useGT(), getGT(), useMessages(), and getMessages() calls that need variable assignment
    const callExpr = refPath.findParent((p) => p.isCallExpression());
    if (callExpr) {
      const parentFunction = refPath.getFunctionParent();
      const asyncScope = parentFunction?.node.async;
      if (
        asyncScope &&
        (originalName === INLINE_TRANSLATION_HOOK ||
          originalName === INLINE_MESSAGE_HOOK)
      ) {
        output.errors.push(
          warnAsyncUseGT(
            config.file,
            `${refPath.node.loc?.start?.line}:${refPath.node.loc?.start?.column}`
          )
        );
        return;
      } else if (
        !asyncScope &&
        (originalName === INLINE_TRANSLATION_HOOK_ASYNC ||
          originalName === INLINE_MESSAGE_HOOK_ASYNC)
      ) {
        output.errors.push(
          warnSyncGetGT(
            config.file,
            `${refPath.node.loc?.start?.line}:${refPath.node.loc?.start?.column}`
          )
        );
        return;
      }

      const isMessageHook =
        originalName === INLINE_MESSAGE_HOOK ||
        originalName === INLINE_MESSAGE_HOOK_ASYNC;
      const isInlineGT =
        originalName === INLINE_TRANSLATION_HOOK ||
        originalName === INLINE_TRANSLATION_HOOK_ASYNC;
      const hookConfig: ParsingConfig = {
        parsingOptions: config.parsingOptions,
        file: config.file,
        ignoreInlineMetadata: isMessageHook,
        ignoreDynamicContent: isMessageHook,
        ignoreInvalidIcu: isMessageHook,
        // TODO: when we add support for array content in gt function, this should just always be false
        ignoreInlineListContent: isInlineGT,
        includeSourceCodeContext: config.includeSourceCodeContext,
        ignoreTaggedTemplates: false,
        ignoreGlobalTaggedTemplates: false,
        // User configurable, otherwise default to DISABLED
        autoderiveMethod:
          config.autoderiveMethod === 'AUTO'
            ? isInlineGT
              ? 'ENABLED'
              : 'DISABLED'
            : config.autoderiveMethod,
      };

      if (t.isCallExpression(callExpr.node, { callee: refPath.node })) {
        const flow = new Flow(hookConfig, output, importMap);
        handleFunctionCall(callExpr, [], undefined, flow);
      }
    }
  }
}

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

/** Import maps by program node, built once per parse. */
const importMaps = new WeakMap<t.Node, Map<string, string>>();

/**
 * Clears all caches. Useful for testing or when file system changes.
 */
export function clearParsingCaches(): void {
  resolveImportPathCache.clear();
  processFunctionCache.clear();
}

const ARRAY_CALLBACK_METHODS = [
  'map',
  'flatMap',
  'forEach',
  'filter',
  'find',
  'some',
  'every',
];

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
  if (fn.isFunctionDeclaration() && fn.node.id) {
    return fn.parentPath.scope.getBinding(fn.node.id.name);
  }
  const parent = fn.parentPath;
  if (parent?.isVariableDeclarator() && t.isIdentifier(parent.node.id)) {
    return parent.scope.getBinding(parent.node.id.name);
  }
  return undefined;
}

/**
 * The nodes on the current path: functions being followed, each with the call or
 * JSX element that passed `t` into it, if any, and the declarators and calls followed.
 */
type Calls = Map<t.Node, NodePath | undefined>;

/** What resolving a value needs: the active calls and the nodes on the current path. */
type Trace = { calls: Calls; seen: Set<t.Node> };

/** Expressions that evaluate to their `expression`, such as `x as const`. */
const WRAPPERS = [
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'ParenthesizedExpression',
];

/** The values of property `key` (every property when undefined) of the given objects, arrays and JSX props. */
function propertyValues(
  objects: NodePath[],
  key: string | undefined,
  trace: Trace
): NodePath[] {
  const spread = (el: NodePath, k: string | undefined) =>
    propertyValues(
      resolveValues(el.get('argument') as NodePath, trace),
      k,
      trace
    );
  return objects.flatMap((obj) => {
    if (obj.isArrayExpression()) {
      const elements = obj.get('elements');
      const shifted = elements
        .slice(0, Number(key))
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

/** The values at `keys`, where an undefined key stands for every element. */
function propertyPathValues(
  objects: NodePath[],
  keys: (string | undefined)[],
  trace: Trace
): NodePath[] {
  return keys.reduce(
    (values, key) => propertyValues(values, key, trace),
    objects
  );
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
      return index === 0 ? propertyPathValues([site], keys, trace) : [];
    }
    const arg = (site as NodePath<t.CallExpression>).get('arguments')[index];
    return arg
      ? propertyPathValues(resolveValues(arg, trace), keys, trace)
      : [];
  };
  const entered = trace.calls.get(fn.node);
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
      ARRAY_CALLBACK_METHODS.includes(
        keyName(callee.node.property, callee.node.computed) ?? ''
      )
      ? propertyPathValues(
          resolveValues(callee.get('object'), trace),
          [undefined, ...keys],
          trace
        )
      : [];
  });
}

/**
 * The functions, objects, arrays and JSX props an expression can evaluate to, found in this file.
 * Follows variables, property access, array callbacks, for-of loops and parameters.
 */
function resolveValues(path: NodePath, trace: Trace): NodePath[] {
  if (trace.seen.has(path.node)) return [];
  trace = { ...trace, seen: new Set(trace.seen).add(path.node) };
  if (WRAPPERS.includes(path.type)) {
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
    return propertyValues(
      resolveValues(path.get('object') as NodePath, trace),
      keyName(
        path.node.property,
        'computed' in path.node && path.node.computed
      ),
      trace
    );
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
  const loop = declarator.parentPath.parentPath;
  if (!keys) return [];
  if (declarator.node.init) {
    return propertyPathValues(
      resolveValues(declarator.get('init') as NodePath, trace),
      keys,
      trace
    );
  }
  return loop?.isForOfStatement()
    ? propertyPathValues(
        resolveValues(loop.get('right'), trace),
        [undefined, ...keys],
        trace
      )
    : [];
}

/**
 * Follows a value that holds the translation callback, at property `keys` of it
 * (the callback itself when empty), to the calls of the callback in this file.
 * Covers direct calls (t('hello')), aliases, objects that carry it ({ t }),
 * functions that return it, and functions and components it is passed to
 * (getData(t), <Field t={t} />), including closures in objects and arrays (labels[kind](t)).
 */
function handleFunctionCall(
  tPath: NodePath,
  config: ParsingConfig,
  state: ParsingState,
  output: ParsingOutput,
  calls: Calls,
  keys: string[] = []
): void {
  const parent = tPath.parentPath;
  if (!parent) return;
  const enter = (site: NodePath, argIndex: number, keys: string[]) => {
    const callee = site.get(site.isJSXOpeningElement() ? 'name' : 'callee');
    const functions = resolveValues(callee as NodePath, {
      calls,
      seen: new Set(),
    }).filter((fn): fn is NodePath<t.Function> => fn.isFunction());
    for (const fn of functions) {
      processFunctionIfMatches(
        argIndex,
        fn.node,
        fn,
        config,
        output,
        calls,
        keys,
        site
      );
    }
    return functions.length;
  };
  const once = (node: t.Node, follow: () => void) => {
    if (calls.has(node)) return;
    calls.set(node, undefined);
    follow();
    calls.delete(node);
  };
  if (
    keys.length === 0 &&
    parent.isCallExpression() &&
    parent.node.callee === tPath.node
  ) {
    // Direct translation call: t('hello')
    processTranslationCall(tPath, config, output);
  } else if (
    keys.length === 0 &&
    !config.ignoreTaggedTemplates &&
    parent.isTaggedTemplateExpression() &&
    parent.node.tag === tPath.node
  ) {
    // Tagged template: t`hello ${name}`
    processTaggedTemplateCall(tPath, config, output);
  } else if (
    (parent.isCallExpression() || parent.isOptionalCallExpression()) &&
    t.isExpression(tPath.node) &&
    parent.node.arguments.includes(tPath.node)
  ) {
    // Passed to another function: getData(t), labels[kind](t)
    const argIndex = parent.node.arguments.indexOf(tPath.node);
    const callee = parent.node.callee;
    const found = enter(parent, argIndex, keys);
    // If not found locally, check if it's an imported function
    if (
      found === 0 &&
      keys.length === 0 &&
      t.isIdentifier(callee) &&
      state.importMap.has(callee.name)
    ) {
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
  } else if (
    parent.isAwaitExpression() ||
    WRAPPERS.includes(parent.type) ||
    (parent.isObjectProperty() && parent.node.value === tPath.node)
  ) {
    // Awaited getGT(), x as const, or a field of an object: { t } or { t: useGT() }
    const key = parent.isObjectProperty()
      ? keyName(parent.node.key, parent.node.computed)
      : undefined;
    if (!parent.isObjectProperty() || key !== undefined) {
      handleFunctionCall(
        parent.isObjectProperty() ? parent.parentPath : parent,
        config,
        state,
        output,
        calls,
        key === undefined ? keys : [key, ...keys]
      );
    }
  } else if (
    keys.length > 0 &&
    (parent.isMemberExpression() || parent.isOptionalMemberExpression()) &&
    parent.node.object === tPath.node &&
    keyName(parent.node.property, parent.node.computed) === keys[0]
  ) {
    // A field read from an object that carries it: form.t
    handleFunctionCall(parent, config, state, output, calls, keys.slice(1));
  } else if (parent.isVariableDeclarator() && parent.node.init === tPath.node) {
    // Stored in a variable: const a = t, const { t } = useForm()
    once(parent.node, () =>
      followPattern(parent.get('id'), config, output, calls, keys)
    );
  } else if (
    parent.isReturnStatement() ||
    (parent.isArrowFunctionExpression() && parent.node.body === tPath.node)
  ) {
    // Returned from a function in this file: follow the call that passed t
    // into it, or else every call of it
    const fn = tPath.getFunctionParent();
    const entered = fn && calls.get(fn.node);
    if (fn && entered) {
      // Back in the caller, where fn may be called again
      calls.delete(fn.node);
      once(entered.node, () =>
        handleFunctionCall(entered, config, state, output, calls, keys)
      );
      calls.set(fn.node, entered);
    } else if (fn) {
      once(fn.node, () => {
        for (const ref of functionNameBinding(fn)?.referencePaths ?? []) {
          const call = ref.parentPath;
          if (call?.isCallExpression() && call.node.callee === ref.node) {
            handleFunctionCall(call, config, state, output, calls, keys);
          }
        }
      });
    }
  }
}

/**
 * Processes a user-defined function that receives a translation callback as a parameter.
 * Validates the function has enough parameters and traces how the translation callback
 * is used within that function's body.
 */
function processFunctionIfMatches(
  argIndex: number,
  functionNode: t.Function,
  functionPath: NodePath,
  config: ParsingConfig,
  output: ParsingOutput,
  calls: Calls,
  keys: string[] = [],
  site?: NodePath
): void {
  if (calls.has(functionNode)) return;
  calls.set(functionNode, site);

  if (functionNode.params.length > argIndex) {
    followPattern(
      (functionPath as NodePath<t.Function>).get('params')[argIndex],
      config,
      output,
      calls,
      keys
    );
  }

  calls.delete(functionNode);
}

/**
 * Follows the binding that a parameter or declaration pattern gives to the value at
 * `keys`, e.g. t in (t) => ..., ({ t }) => ... or const { t: translate } = useForm().
 */
function followPattern(
  pattern: NodePath,
  config: ParsingConfig,
  output: ParsingOutput,
  calls: Calls,
  keys: string[]
): void {
  if (pattern.isAssignmentPattern()) {
    followPattern(pattern.get('left'), config, output, calls, keys);
  } else if (pattern.isIdentifier()) {
    const binding = pattern.scope.getBinding(pattern.node.name);
    // Import map of this binding's file, to handle cross-file calls
    const program: NodePath = pattern.scope.getProgramParent().path;
    const importMap = importMaps.get(program.node) ?? buildImportMap(program);
    importMaps.set(program.node, importMap);
    for (const refPath of binding?.referencePaths ?? []) {
      handleFunctionCall(
        refPath,
        config,
        { visited: new Set(), importMap },
        output,
        calls,
        keys
      );
    }
  } else if (pattern.isObjectPattern() && keys.length > 0) {
    for (const prop of pattern.get('properties')) {
      if (
        prop.isObjectProperty() &&
        keyName(prop.node.key, prop.node.computed) === keys[0]
      ) {
        followPattern(
          prop.get('value') as NodePath,
          config,
          output,
          calls,
          keys.slice(1)
        );
      }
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
    // Fresh map per cross-file parse — node identity is only stable within a single parse.
    // Cross-file cycles are already guarded by processFunctionCache above.
    const visitedFunctions: Calls = new Map();
    // Update config.file so relative imports in the target file resolve correctly
    const crossFileConfig: ParsingConfig = { ...config, file: filePath };

    traverse(ast, {
      // Handle function declarations: function getInfo(t) { ... }
      FunctionDeclaration(path) {
        if (path.node.id?.name === functionName) {
          found = true;
          processFunctionIfMatches(
            argIndex,
            path.node,
            path,
            crossFileConfig,
            output,
            visitedFunctions
          );
        }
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
          found = true;
          const initPath = path.get('init') as NodePath;
          processFunctionIfMatches(
            argIndex,
            path.node.init,
            initPath,
            crossFileConfig,
            output,
            visitedFunctions
          );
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
        handleFunctionCall(
          callExpr,
          hookConfig,
          { visited: new Set(), importMap },
          output,
          new Map()
        );
      }
    }
  }
}

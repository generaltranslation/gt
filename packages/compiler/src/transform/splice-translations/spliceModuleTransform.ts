import path from 'node:path';
import traverse, { type NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import type { TransformState } from '../../state/types';
import { GT_IMPORT_SOURCES } from '../../utils/constants/gt/constants';
import {
  LOAD_TRANSLATIONS,
  isCatalogLoader,
} from '../chunk-translations/chunkTranslationsModule';
import type { SpliceSlotKind } from './resolveSpliceConfig';
import { createSlotPlaceholder } from './slotPlaceholders';

// The function gt-react starts a single-page app with
const INITIALIZE_SPA = 'initializeGTSPA';
const CACHE_URL = 'cacheUrl';
const RELOAD_OPTION = '_reload';
const RELOAD_GLOBAL = '__gtR';
const LOCALE_GLOBAL = '__gtL';
const SPLICE_HEADER_IDENTIFIER = '__gt';

// The hashes the compiler computes, which the build finds again in its chunks
const COMPUTED_HASH = /^[0-9a-f]{16}$/;

/**
 * Records a slot a call site reads and returns the placeholder it passes
 * until its chunk is rendered. Undefined for a hash the compiler did not
 * compute, which the call site keeps. A hash names its message, so a hash
 * recorded again has the same default value; a tree is kept over JSX's null.
 */
export function recordSpliceSlot(
  state: TransformState,
  hash: string,
  kind: SpliceSlotKind,
  defaultValue: unknown
): string | undefined {
  const splice = state.settings.spliceTranslations;
  if (!splice || !COMPUTED_HASH.test(hash)) return undefined;
  const recorded = splice.slots.get(hash);
  if (!recorded || (recorded.kind === 'jsx' && kind === 'tree')) {
    splice.slots.set(hash, { hash, kind, defaultValue });
  }
  return createSlotPlaceholder(hash);
}

/**
 * Records a call site that reads its translation by hash at runtime, which a
 * build that splices translations leaves untranslated in target locales.
 */
export function recordUnsplicedSite(
  state: TransformState,
  reason: string
): void {
  const { spliceTranslations, filename = '' } = state.settings;
  spliceTranslations?.unspliced.add(
    `${path.relative(process.cwd(), filename)} (${reason})`
  );
}

/**
 * Makes each call of `initializeGTSPA` imported from gt-react load no
 * translations: it takes out `loadTranslations`, so the bundler drops the
 * catalogs it imports, and sets `cacheUrl: null`, so a project ID does not
 * load them from the GT CDN. Settings it spreads or passes by name get
 * `loadTranslations: undefined` after them, and a `const` object literal
 * read only there loses its loader too. A spliced chunk carries its own
 * messages, so the locale a static document's bootstrap script sets
 * (`window.__gtL`) overrides the app's `locale`. Returns whether the file
 * changed.
 */
export function dropSpliceCatalogLoader(ast: t.File): boolean {
  const locals = new Set<string>();
  const namespaces = new Set<string>();
  for (const statement of ast.program.body) {
    if (
      !t.isImportDeclaration(statement) ||
      statement.importKind === 'type' ||
      statement.source.value !== GT_IMPORT_SOURCES.GT_REACT
    ) {
      continue;
    }
    for (const specifier of statement.specifiers) {
      if (t.isImportNamespaceSpecifier(specifier)) {
        namespaces.add(specifier.local.name);
      } else if (
        t.isImportSpecifier(specifier) &&
        specifier.importKind !== 'type' &&
        (t.isIdentifier(specifier.imported)
          ? specifier.imported.name
          : specifier.imported.value) === INITIALIZE_SPA
      ) {
        locals.add(specifier.local.name);
      }
    }
  }
  if (!locals.size && !namespaces.size) return false;
  const isModuleBinding = (callPath: NodePath, name: string) =>
    callPath.scope.getBinding(name)?.kind === 'module';
  let changed = false;
  traverse(ast, {
    CallExpression(callPath) {
      const { callee, arguments: args } = callPath.node;
      const isInitializeSpa =
        (t.isIdentifier(callee) &&
          locals.has(callee.name) &&
          isModuleBinding(callPath, callee.name)) ||
        (t.isMemberExpression(callee) &&
          t.isIdentifier(callee.object) &&
          namespaces.has(callee.object.name) &&
          isModuleBinding(callPath, callee.object.name) &&
          (callee.computed
            ? t.isStringLiteral(callee.property, { value: INITIALIZE_SPA })
            : t.isIdentifier(callee.property, { name: INITIALIZE_SPA })));
      if (!isInitializeSpa) return;
      const [options] = args;
      const disabled = t.objectProperty(
        t.identifier(CACHE_URL),
        t.nullLiteral()
      );
      const reloadFallback = t.objectProperty(
        t.identifier(RELOAD_OPTION),
        t.conditionalExpression(
          isBrowser(),
          windowGlobal(RELOAD_GLOBAL),
          t.identifier('undefined')
        )
      );
      const documentLocale = t.spreadElement(
        t.conditionalExpression(
          t.logicalExpression('&&', isBrowser(), windowGlobal(LOCALE_GLOBAL)),
          t.objectExpression([
            t.objectProperty(
              t.identifier('locale'),
              windowGlobal(LOCALE_GLOBAL)
            ),
          ]),
          t.objectExpression([])
        )
      );
      const noLoader = t.objectProperty(
        t.identifier(LOAD_TRANSLATIONS),
        t.identifier('undefined')
      );
      if (options === undefined) {
        args.push(
          t.objectExpression([reloadFallback, documentLocale, disabled])
        );
      } else if (t.isObjectExpression(options)) {
        const hasReload = options.properties.some(isReloadOption);
        const spreads = options.properties.filter((property) =>
          t.isSpreadElement(property)
        );
        for (const spread of spreads) {
          if (t.isIdentifier(spread.argument)) {
            dropLoaderFromSettings(callPath, spread.argument);
          }
        }
        options.properties = options.properties.filter(isKeptOption);
        if (!hasReload) options.properties.unshift(reloadFallback);
        options.properties.push(documentLocale);
        if (spreads.length) options.properties.push(noLoader);
        options.properties.push(disabled);
      } else if (t.isExpression(options)) {
        if (t.isIdentifier(options)) dropLoaderFromSettings(callPath, options);
        args[0] = t.objectExpression([
          reloadFallback,
          t.spreadElement(options),
          documentLocale,
          noLoader,
          disabled,
        ]);
      } else {
        return;
      }
      changed = true;
    },
  });
  return changed;
}

function isBrowser(): t.Expression {
  return t.binaryExpression(
    '!==',
    t.unaryExpression('typeof', t.identifier('window')),
    t.stringLiteral('undefined')
  );
}

function windowGlobal(name: string): t.MemberExpression {
  return t.memberExpression(t.identifier('window'), t.identifier(name));
}

function isKeptOption(property: t.ObjectExpression['properties'][number]) {
  return !isCatalogLoader(property) && !isCacheUrl(property);
}

/**
 * Takes the loader out of the object literal a `const` holds when the call
 * is its only reader, so the bundler drops the catalogs it imports.
 */
function dropLoaderFromSettings(
  callPath: NodePath<t.CallExpression>,
  reference: t.Identifier
): void {
  const binding = callPath.scope.getBinding(reference.name);
  if (
    binding?.kind !== 'const' ||
    !binding.constant ||
    binding.referencePaths.length !== 1 ||
    binding.referencePaths[0].node !== reference
  ) {
    return;
  }
  const declarator = binding.path;
  if (
    !declarator.isVariableDeclarator() ||
    !t.isObjectExpression(declarator.node.init) ||
    declarator.parentPath.parentPath?.isExportNamedDeclaration()
  ) {
    return;
  }
  const { id } = declarator.node;
  if (t.isIdentifier(id)) {
    declarator.node.init.properties =
      declarator.node.init.properties.filter(isKeptOption);
    return;
  }
  if (!t.isObjectPattern(id)) return;
  const extractedKeys = new Set<string>();
  let bindsRest = false;
  for (const prop of id.properties) {
    if (t.isRestElement(prop)) {
      if (t.isIdentifier(prop.argument, { name: reference.name })) {
        bindsRest = true;
      }
      continue;
    }
    if (!t.isObjectProperty(prop) || prop.computed) return;
    const key = t.isIdentifier(prop.key)
      ? prop.key.name
      : t.isStringLiteral(prop.key)
        ? prop.key.value
        : undefined;
    if (key === undefined) return;
    extractedKeys.add(key);
  }
  if (!bindsRest) return;
  const keepLoader = extractedKeys.has(LOAD_TRANSLATIONS);
  const keepCacheUrl = extractedKeys.has(CACHE_URL);
  declarator.node.init.properties = declarator.node.init.properties.filter(
    (property) =>
      (keepLoader || !isCatalogLoader(property)) &&
      (keepCacheUrl || !isCacheUrl(property))
  );
}

function isCacheUrl(property: t.ObjectExpression['properties'][number]) {
  return (
    !t.isSpreadElement(property) &&
    !property.computed &&
    (t.isIdentifier(property.key, { name: CACHE_URL }) ||
      t.isStringLiteral(property.key, { value: CACHE_URL }))
  );
}

function isReloadOption(property: t.ObjectExpression['properties'][number]) {
  return (
    !t.isSpreadElement(property) &&
    !property.computed &&
    (t.isIdentifier(property.key, { name: RELOAD_OPTION }) ||
      t.isStringLiteral(property.key, { value: RELOAD_OPTION }))
  );
}

/**
 * Renames any user binding named `__gt` or a live-switch callee in the module
 * so it cannot collide with the chunk's header or shadow slot/helper references.
 */
export function renameSpliceHeaderCollisions(
  ast: t.File,
  extraIdentifiers: readonly string[] = []
): boolean {
  const reserved = new Set<string>([
    SPLICE_HEADER_IDENTIFIER,
    ...extraIdentifiers,
  ]);
  let changed = false;
  traverse(ast, {
    Scope(scopePath) {
      for (const name of reserved) {
        if (scopePath.scope.hasOwnBinding(name)) {
          scopePath.scope.rename(
            name,
            scopePath.scope.generateUid(name.replace(/^_+/, '') || 'gt')
          );
          changed = true;
        }
      }
    },
  });
  return changed;
}

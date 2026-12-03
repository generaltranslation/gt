import path from 'node:path';
import traverse, { type NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import type { TransformState } from '../../state/types';
import { GT_IMPORT_SOURCES } from '../../utils/constants/gt/constants';
import {
  LOAD_TRANSLATIONS,
  isCatalogLoader,
} from '../chunk-translations/chunkTranslationsModule';
import type {
  SpliceSlotKind,
  SpliceTranslationsState,
} from './resolveSpliceConfig';
import { createSlotPlaceholder } from './slotPlaceholders';

const INITIALIZE_SPA = 'initializeGTSPA';
const CACHE_URL = 'cacheUrl';
const RELOAD_OPTION = '_reload';
const LOCALE_COOKIE_OPTION = 'localeCookieName';
const ENABLE_I18N_COOKIE_OPTION = 'enableI18nCookieName';
const RESERVED_SPLICE_GLOBALS = ['__gt', '__gtM'] as const;
const COMPUTED_HASH = /^[0-9a-f]{16}$/;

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
 * Strips `loadTranslations` and disables `cacheUrl` on `initializeGTSPA` calls
 * so spliced builds drop runtime catalog chunks and wire live-switch hooks.
 */
export function dropSpliceCatalogLoader(
  ast: t.File,
  splice?: Pick<SpliceTranslationsState, 'cookieName' | 'enableI18nCookieName'>
): boolean {
  const locals = new Set<string>();
  const namespaces = new Set<string>();
  for (const stmt of ast.program.body) {
    if (
      !t.isImportDeclaration(stmt) ||
      stmt.importKind === 'type' ||
      stmt.source.value !== GT_IMPORT_SOURCES.GT_REACT
    ) {
      continue;
    }
    for (const spec of stmt.specifiers) {
      if (t.isImportNamespaceSpecifier(spec)) namespaces.add(spec.local.name);
      else if (
        t.isImportSpecifier(spec) &&
        spec.importKind !== 'type' &&
        (t.isIdentifier(spec.imported)
          ? spec.imported.name
          : spec.imported.value) === INITIALIZE_SPA
      ) {
        locals.add(spec.local.name);
      }
    }
  }
  if (!locals.size && !namespaces.size) return false;
  const isModule = (p: NodePath, name: string) =>
    p.scope.getBinding(name)?.kind === 'module';
  const isBrowser = () =>
    t.binaryExpression(
      '!==',
      t.unaryExpression('typeof', t.identifier('window')),
      t.stringLiteral('undefined')
    );
  const winGlobal = (name: string) =>
    t.memberExpression(t.identifier('window'), t.identifier(name));

  let changed = false;
  traverse(ast, {
    CallExpression(callPath) {
      const { callee, arguments: args } = callPath.node;
      const matched =
        (t.isIdentifier(callee) &&
          locals.has(callee.name) &&
          isModule(callPath, callee.name)) ||
        (t.isMemberExpression(callee) &&
          t.isIdentifier(callee.object) &&
          namespaces.has(callee.object.name) &&
          isModule(callPath, callee.object.name) &&
          (callee.computed
            ? t.isStringLiteral(callee.property, { value: INITIALIZE_SPA })
            : t.isIdentifier(callee.property, { name: INITIALIZE_SPA })));
      if (!matched) return;
      const [options] = args;
      const disabled = t.objectProperty(
        t.identifier(CACHE_URL),
        t.nullLiteral()
      );
      const reloadFallback = t.objectProperty(
        t.identifier(RELOAD_OPTION),
        t.conditionalExpression(
          isBrowser(),
          winGlobal('__gtR'),
          t.identifier('undefined')
        )
      );
      const documentLocale = t.spreadElement(
        t.conditionalExpression(
          t.logicalExpression('&&', isBrowser(), winGlobal('__gtL')),
          t.objectExpression([
            t.objectProperty(t.identifier('locale'), winGlobal('__gtL')),
          ]),
          t.objectExpression([])
        )
      );
      const cookieProps = splice
        ? [
            t.objectProperty(
              t.identifier(LOCALE_COOKIE_OPTION),
              t.stringLiteral(splice.cookieName)
            ),
            t.objectProperty(
              t.identifier(ENABLE_I18N_COOKIE_OPTION),
              t.stringLiteral(splice.enableI18nCookieName)
            ),
          ]
        : [];
      const noLoader = t.objectProperty(
        t.identifier(LOAD_TRANSLATIONS),
        t.identifier('undefined')
      );
      if (options === undefined) {
        args.push(
          t.objectExpression([
            reloadFallback,
            documentLocale,
            ...cookieProps,
            disabled,
          ])
        );
      } else if (t.isObjectExpression(options)) {
        const hasReload = options.properties.some((p) =>
          isOptionKey(p, RELOAD_OPTION)
        );
        const spreads = options.properties.filter((p) => t.isSpreadElement(p));
        for (const spread of spreads) {
          if (t.isIdentifier(spread.argument)) {
            dropLoaderFromSettings(callPath, spread.argument);
          }
        }
        options.properties = options.properties.filter(isKeptOption);
        options.properties.unshift(
          ...(hasReload ? [] : [reloadFallback]),
          documentLocale
        );
        if (spreads.length) options.properties.push(noLoader);
        options.properties.push(...cookieProps, disabled);
      } else if (t.isExpression(options)) {
        if (t.isIdentifier(options)) dropLoaderFromSettings(callPath, options);
        args[0] = t.objectExpression([
          reloadFallback,
          documentLocale,
          t.spreadElement(options),
          ...cookieProps,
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

const isKeptOption = (prop: t.ObjectExpression['properties'][number]) =>
  !isCatalogLoader(prop) && !isOptionKey(prop, CACHE_URL);

const isOptionKey = (
  prop: t.ObjectExpression['properties'][number],
  name: string
) =>
  !t.isSpreadElement(prop) &&
  !prop.computed &&
  (t.isIdentifier(prop.key, { name }) ||
    t.isStringLiteral(prop.key, { value: name }));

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
  const decl = binding.path;
  if (
    !decl.isVariableDeclarator() ||
    !t.isObjectExpression(decl.node.init) ||
    decl.parentPath.parentPath?.isExportNamedDeclaration()
  ) {
    return;
  }
  const { id } = decl.node;
  if (t.isIdentifier(id)) {
    decl.node.init.properties = decl.node.init.properties.filter(isKeptOption);
    return;
  }
  if (!t.isObjectPattern(id)) return;
  const extracted = new Set<string>();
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
    extracted.add(key);
  }
  if (!bindsRest) return;
  decl.node.init.properties = decl.node.init.properties.filter(
    (p) =>
      (extracted.has(LOAD_TRANSLATIONS) || !isCatalogLoader(p)) &&
      (extracted.has(CACHE_URL) || !isOptionKey(p, CACHE_URL))
  );
}

/**
 * Renames any user binding named `__gt` or `__gtM` so it cannot shadow the
 * chunk's splice header or live-switch helper.
 */
export function renameSpliceHeaderCollisions(ast: t.File): boolean {
  let changed = false;
  traverse(ast, {
    Scope(scopePath) {
      for (const name of RESERVED_SPLICE_GLOBALS) {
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

import { isGTMessageHelperName } from 'generaltranslation/internal';
import type { SvelteNode, SvelteRoot } from './types.js';

export const GT_SVELTE_PACKAGE = 'gt-svelte';

/** gt-svelte component exports the extractor understands. */
export type GTComponentKind =
  | 'T'
  | 'Var'
  | 'Num'
  | 'N'
  | 'Currency'
  | 'DateTime'
  | 'RelativeTime'
  | 'Select'
  | 'Plural'
  | 'Ordinal';

const COMPONENT_EXPORTS = new Set<string>([
  'T',
  'Var',
  'Num',
  'N',
  'Currency',
  'DateTime',
  'RelativeTime',
  'Select',
  'Plural',
  'Ordinal',
]);

const SPA_PACKAGE = 'gt-svelte/spa';

export function messageHelper(
  source: string,
  name: string
): string | undefined {
  if (source === SPA_PACKAGE) return name === 't' ? name : undefined;
  if (name === 't') return;
  if (source === 'gt-i18n') {
    if (name === 'msg' || name === 'getGT' || name === 'useGT') return;
  } else if (source !== GT_SVELTE_PACKAGE) return;
  return isGTMessageHelperName(name) ? name : undefined;
}

/** Local names bound to gt-svelte exports in a component's scripts. */
export type GTBindings = {
  /** Local component tag name -> gt-svelte export. */
  components: Map<string, GTComponentKind>;
  /** Import specifier -> helper name or namespace source, distinct across scripts. */
  messageImports: Map<SvelteNode, string>;
  /** Local names of `import * as ns from 'gt-svelte'`. */
  namespaces: Set<string>;
};

/**
 * Collects gt-svelte bindings from the instance and module scripts, including
 * aliased (`import { T as Translate }`) and namespace imports.
 */
export function collectGTBindings(root: SvelteRoot): GTBindings {
  const bindings: GTBindings = {
    components: new Map(),
    messageImports: new Map(),
    namespaces: new Set(),
  };
  for (const script of [root.module, root.instance]) {
    for (const statement of script?.content.body ?? []) {
      if (statement.type !== 'ImportDeclaration') continue;
      const { value: source } = statement.source as { value: string };
      if (
        source !== GT_SVELTE_PACKAGE &&
        source !== SPA_PACKAGE &&
        source !== 'gt-i18n'
      )
        continue;
      if (statement.importKind === 'type') continue;
      for (const specifier of statement.specifiers as SvelteNode[]) {
        const local = (specifier.local as { name: string }).name;
        if (specifier.type === 'ImportNamespaceSpecifier') {
          if (source === GT_SVELTE_PACKAGE) bindings.namespaces.add(local);
          bindings.messageImports.set(specifier, source);
          continue;
        }
        if (specifier.type !== 'ImportSpecifier') continue;
        if (specifier.importKind === 'type') continue;
        const imported = getImportedName(specifier);
        if (source === GT_SVELTE_PACKAGE && COMPONENT_EXPORTS.has(imported)) {
          bindings.components.set(local, imported as GTComponentKind);
        }
        const helper = messageHelper(source, imported);
        if (helper) bindings.messageImports.set(specifier, helper);
      }
    }
  }
  return bindings;
}

/** Resolves a template component name such as `T` or `GT.T`. */
export function resolveComponent(
  bindings: GTBindings,
  name: string
): GTComponentKind | undefined {
  const direct = bindings.components.get(name);
  if (direct) return direct;
  const dot = name.indexOf('.');
  if (dot === -1) return undefined;
  const namespace = name.slice(0, dot);
  const member = name.slice(dot + 1);
  if (bindings.namespaces.has(namespace) && COMPONENT_EXPORTS.has(member)) {
    return member as GTComponentKind;
  }
  return undefined;
}

export function hasGTBindings(bindings: GTBindings): boolean {
  return (
    bindings.components.size > 0 ||
    bindings.messageImports.size > 0 ||
    bindings.namespaces.size > 0
  );
}

function getImportedName(specifier: SvelteNode): string {
  const imported = specifier.imported as { name?: string; value?: string };
  return imported.name ?? imported.value ?? '';
}

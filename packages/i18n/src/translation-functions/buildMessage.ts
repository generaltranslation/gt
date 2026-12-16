import type { MessageTree, MessageFormats } from '@generaltranslation/icu';
import {
  templateToMessage,
  type TemplateBranch,
  type TemplateHole,
} from '@generaltranslation/icu/internal';
import { createGtI18nDiagnostic } from '../logs/diagnostics';
import {
  type Branch,
  getVariable,
  isAnonymousValue,
  n,
  isPlaceholder,
  type Part,
  PLACEHOLDER,
} from './placeholders';
import { hashMessageTree, type MessageTreeMetadata } from './renderMessage';

type BuiltMessage = {
  tree: MessageTree;
  /** Formatting values for every argument in the tree, keyed by name. */
  values: Record<string, unknown>;
  /** Formatting context of each formatted argument, keyed by name. */
  formats: MessageFormats;
};

/** Converts template strings and runtime placeholders into a message tree. */
export function buildMessage(
  strings: readonly string[],
  holes: readonly unknown[]
): BuiltMessage {
  // Null prototype so names like `__proto__` stay own entries.
  const values: Record<string, unknown> = Object.create(null);
  const built = templateToMessage(
    strings,
    holes.map((hole) => toTreeHole(hole, values))
  );
  for (const [name, value] of built.values) bindValue(values, name, value);
  return { tree: built.tree, values, formats: built.formats };
}

/** What a call site keeps between renders. */
export type Site = {
  tree: MessageTree;
  formats: MessageFormats;
  /** What of the holes decided the tree; holes with the same shape build the same tree. */
  shape: unknown[];
  /** The names the builder gave the values written without one, in order. */
  anonymous: string[];
  /** The metadata the tree was last hashed with, with that hash. */
  hashed?: MessageTreeMetadata & { $_hash: string };
};

// A tagged template's strings are one array per call site.
// shortcut: Hermes gives call sites with the same text one array, so they share a site and build in turn; the compiler's Babel plugin gives each its own. Keep a site per shape when a profile shows it without that plugin.
const sites = new WeakMap<readonly string[], Site>();

const NO_VALUES: Record<string, unknown> = Object.freeze(Object.create(null));

/**
 * Like buildMessage, for a call site that renders again and again. A tree
 * depends on its template's text, the names of its values and the branches
 * and options of its helpers, not on the values, so while those stay the same
 * the site's tree is reused and only the values are bound. Such a site is
 * returned, for withSiteHash to keep the tree's hash on. The holes are read
 * twice when a site is built, so a getter that answers differently each time
 * is not supported in a helper's options or branches.
 */
export function buildSiteMessage(
  strings: readonly string[],
  holes: readonly unknown[]
): BuiltMessage & { site?: Site } {
  let site = sites.get(strings);
  // Text alone has nothing to read or bind.
  if (site && !holes.length) {
    return { tree: site.tree, values: NO_VALUES, formats: site.formats, site };
  }
  // Null prototype so names like `__proto__` stay own entries.
  const values: Record<string, unknown> = Object.create(null);
  const shape: unknown[] = [];
  const unnamed: unknown[] = [];
  const kept = holes.every((hole) => scan(hole, shape, values, unnamed));
  if (
    kept &&
    site &&
    shape.length === site.shape.length &&
    shape.every((part, i) => part === site!.shape[i])
  ) {
    site.anonymous.forEach((name, i) => bindValue(values, name, unnamed[i]));
    return { tree: site.tree, values, formats: site.formats, site };
  }
  const built = buildMessage(strings, holes);
  if (!kept) return built;
  site = {
    tree: built.tree,
    formats: built.formats,
    shape,
    // The builder binds the values it numbered after the named ones, in tree order.
    anonymous: Object.keys(built.values).filter((name) => !(name in values)),
  };
  sites.set(strings, site);
  return { ...built, site };
}

/**
 * Adds what of a hole decides its tree to `shape`, and binds the hole's
 * values. False for a hole whose tree is not kept: a helper given a value
 * without a name, which the builder numbers in tree order.
 */
function scan(
  hole: unknown,
  shape: unknown[],
  values: Record<string, unknown>,
  // The values without a name, where one may stand: directly in the template.
  unnamed?: unknown[]
): boolean {
  if (hole === n || isAnonymousValue(hole)) {
    if (hole !== n && !unnamed?.push(hole)) return false;
    // `n` itself, or nothing for a value without a name: neither is a name.
    shape.push(hole === n ? n : undefined);
    return true;
  }
  if (!isPlaceholder(hole)) {
    const [name, value] = getVariable(hole);
    bindValue(values, name, value);
    shape.push(name);
    return true;
  }
  const kind = hole[PLACEHOLDER];
  // The symbol first, which no name is, so a helper never reads as a value.
  shape.push(PLACEHOLDER, kind);
  const part = (fragment: Part): boolean => {
    shape.push(fragment.strings);
    return fragment.holes.every((inner) => scan(inner, shape, values));
  };
  if (kind === 'fragment') return part(hole);
  // dyn() and derive() text is part of the tree.
  if (kind === 'dyn' || kind === 'derive') return shape.push(hole.value) > 0;
  if (hole.name === undefined) return false;
  bindValue(values, hole.name, hole.value);
  // A number's or date's options, or a choice's branches.
  const entries = Object.entries(
    ('branches' in hole ? hole.branches : hole.options) ?? {}
  );
  shape.push(hole.name, entries.length);
  return entries.every(([key, entry]) => {
    shape.push(key);
    return isPlaceholder(entry) ? part(entry as Part) : shape.push(entry) > 0;
  });
}

/** The metadata with the hash of the site's tree, unless it has a `$_hash`. */
export function withSiteHash(
  site: Site,
  metadata: MessageTreeMetadata
): MessageTreeMetadata {
  if (metadata.$_hash !== undefined) return metadata;
  const { context, maxChars, requiresReview } = metadata;
  const { hashed } = site;
  if (
    hashed &&
    hashed.context === context &&
    hashed.maxChars === maxChars &&
    hashed.requiresReview === requiresReview
  ) {
    return hashed;
  }
  return (site.hashed = {
    context,
    maxChars,
    requiresReview,
    $_hash: hashMessageTree(site.tree, metadata),
  });
}

function toTreeHole(
  hole: unknown,
  values: Record<string, unknown>
): TemplateHole {
  if (hole === n) return { kind: 'pound' };
  if (isAnonymousValue(hole)) {
    return {
      kind: 'anonymous',
      value: hole,
    };
  }
  if (!isPlaceholder(hole)) {
    const [name, value] = getVariable(hole);
    bindValue(values, name, value);
    return { kind: 'argument', name };
  }
  switch (hole[PLACEHOLDER]) {
    case 'fragment':
      return {
        kind: 'fragment',
        strings: hole.strings,
        holes: hole.holes.map((nested) => toTreeHole(nested, values)),
      };
    // dyn() text joins the message like derive() text; tx translates it in context.
    case 'dyn':
    case 'derive':
      // Derived text is static, so it reads as if written in the template.
      return { kind: 'fragment', strings: [hole.value], holes: [] };
    case 'number':
      return {
        kind: 'number',
        ...toHoleVariable(hole, values),
        options: hole.options,
      };
    case 'date':
    case 'time':
      return {
        kind: hole[PLACEHOLDER],
        ...toHoleVariable(hole, values),
        options: hole.options,
      };
    default: {
      const variable = toHoleVariable(hole, values);
      const branches: Record<string, TemplateBranch | undefined> =
        Object.create(null);
      for (const [key, branch] of Object.entries(hole.branches)) {
        branches[key] = toTreeBranch(branch, values);
      }
      return { kind: hole[PLACEHOLDER], ...variable, branches };
    }
  }
}

// A named value is bound here; the builder numbers an unnamed one as `_gt_N`.
function toHoleVariable(
  hole: { name: string | undefined; value: unknown },
  values: Record<string, unknown>
): { name: string } | { value: unknown } {
  if (hole.name === undefined) return { value: hole.value };
  bindValue(values, hole.name, hole.value);
  return { name: hole.name };
}

function toTreeBranch(
  branch: Branch | undefined,
  values: Record<string, unknown>
): TemplateBranch | undefined {
  if (branch == null || typeof branch === 'string') return branch;
  return {
    strings: branch.strings,
    holes: branch.holes.map((hole) => toTreeHole(hole, values)),
  };
}

function createConflictingPlaceholderError(name: string): string {
  return createGtI18nDiagnostic({
    severity: 'Error',
    whatHappened: `The t template placeholder "${name}" is bound to different values`,
    fix: 'Give each distinct value its own placeholder name',
  });
}

// One name is one ICU argument, so it can only carry one value per message.
function bindValue(
  values: Record<string, unknown>,
  name: string,
  value: unknown
): void {
  if (name in values && !Object.is(values[name], value)) {
    throw new Error(createConflictingPlaceholderError(name));
  }
  values[name] = value;
}

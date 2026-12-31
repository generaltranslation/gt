import { isDeepStrictEqual } from 'node:util';
import type { JsxChildren } from '@generaltranslation/format';
import { getPluralForm } from 'generaltranslation/internal';

/** The name the legacy CLI gave an unnamed variable of each type, before `_<id>`. */
const legacyVariableNames: Record<string, string> = {
  v: 'value',
  n: 'n',
  d: 'date',
  rt: 'time',
  c: 'cost',
};
const LEGACY_VARIABLE_PREFIX = '_gt_';

type Node = Record<string, unknown>;

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A legacy variable could leave out its type and id; an element never has a name.
function isVariable(node: Node): boolean {
  return typeof node.v === 'string' || typeof node.k === 'string';
}

function legacyVariableName(node: Node): string | undefined {
  const name = legacyVariableNames[node.v as string];
  return name === undefined || typeof node.i !== 'number'
    ? undefined
    : `${LEGACY_VARIABLE_PREFIX}${name}_${node.i}`;
}

/** Maps every node of JSX children, or returns undefined when `map` does for any node. */
function mapJsx(
  children: unknown,
  map: (node: Node) => Node | undefined
): unknown {
  let failed = false;
  const visit = (child: unknown): unknown => {
    if (Array.isArray(child)) return child.map(visit);
    if (!isNode(child)) return child;
    const mapped = map(child);
    if (mapped === undefined) {
      failed = true;
      return child;
    }
    if (isVariable(mapped)) return mapped;
    const result: Node = { ...mapped };
    if ('c' in mapped) result.c = visit(mapped.c);
    if (isNode(mapped.d) && isNode(mapped.d.b)) {
      result.d = {
        ...mapped.d,
        b: Object.fromEntries(
          Object.entries(mapped.d.b).map(([key, branch]) => [
            key,
            visit(branch),
          ])
        ),
      };
    }
    return result;
  };
  const result = visit(children);
  return failed ? undefined : result;
}

/**
 * The JSX children a `<T>` had before samsara: an unnamed variable carried the
 * name `_gt_<type>_<id>`, and `<Select>` was `<Branch>`. Undefined when the
 * children use something the legacy CLI had no name for.
 */
export function toLegacyJsx(children: JsxChildren): JsxChildren | undefined {
  return mapJsx(children, (node) => {
    if (isVariable(node)) {
      if (node.k !== undefined) return node;
      const k = legacyVariableName(node);
      return k === undefined ? undefined : { ...node, k };
    }
    if (isNode(node.d) && node.d.t === 's') {
      return { ...node, t: 'Branch', d: { ...node.d, t: 'b' } };
    }
    return node;
  }) as JsxChildren | undefined;
}

function fromLegacyBranch(node: Node): Node {
  return isNode(node.d) && node.d.t === 'b'
    ? { ...node, t: 'Select', d: { ...node.d, t: 's' } }
    : node;
}

function fromLegacyVariable(node: Node): Node {
  if (node.k !== legacyVariableName(node)) return node;
  const { k: _k, ...variable } = node;
  return variable;
}

/** The one of `variables` that `matches`, or undefined when none or several do. */
function only(variables: Node[], matches: (variable: Node) => boolean) {
  const found = variables.filter(matches);
  return found.length === 1 ? found[0] : undefined;
}

class UncarriedTranslation extends Error {}

const legacyPluralForms = new Set([
  'singular',
  'plural',
  'dual',
  'zero',
  'one',
  'two',
  'few',
  'many',
  'other',
]);

/** The key of the branch gt-react 10 picked for `n` among `forms`, or '' when none fit. */
function legacyPluralForm(
  n: number,
  forms: string[],
  rules: Intl.PluralRules
): string {
  const category = rules.select(n);
  const abs = Math.abs(n);
  if (abs === 0 && forms.includes('zero')) return 'zero';
  if (abs === 1) {
    if (forms.includes('singular')) return 'singular';
    if (forms.includes('one')) return 'one';
  }
  if (category === 'one' && forms.includes('singular')) return 'singular';
  if (abs === 2) {
    if (forms.includes('dual')) return 'dual';
    if (forms.includes('two')) return 'two';
  }
  if (category === 'two' && forms.includes('dual')) return 'dual';
  if (forms.includes(category)) return category;
  if (forms.includes('plural')) return 'plural';
  if (forms.includes('other')) return 'other';
  return '';
}

/** Counts that reach every plural category of every CLDR locale. */
const counts = [
  ...Array.from({ length: 201 }, (_, n) => n),
  1000,
  10_000,
  100_000,
  1_000_000,
  0.1,
  0.5,
  1.1,
  1.5,
  2.1,
  2.5,
  10.5,
];
/** The counts the legacy selector picked a branch for by its value rather than its category. */
const legacyExactCounts = new Set([0, 1, 2]);

/** A translated branch and the key of the source branch it renders with; undefined when the source renders untranslated. */
type Pairing = { target: unknown; source: string | undefined } | undefined;

function readsSource(content: unknown): boolean {
  return Array.isArray(content) ? content.some(isNode) : isNode(content);
}

function samePairing(a: Pairing, b: Pairing): boolean {
  if (a === undefined || b === undefined) return a === b;
  return (
    isDeepStrictEqual(a.target, b.target) &&
    (a.source === b.source || !readsSource(a.target))
  );
}

function branchesOf(node: Node): Node {
  return isNode(node.d) && isNode(node.d.b) ? node.d.b : {};
}

/** The branches, by current key, that the current renderer pairs with the source as the legacy one did in every situation, without those the others cover. */
function fitBranches<S>(
  situations: S[],
  legacy: (situation: S) => Pairing,
  select: (situation: S, keys: string[]) => string,
  sourceBranches: Node,
  candidate: Map<string, NonNullable<Pairing>>
): Map<string, NonNullable<Pairing>> {
  const sourceKeyOf = (key: string) =>
    Object.hasOwn(sourceBranches, key)
      ? key
      : Object.hasOwn(sourceBranches, 'other')
        ? 'other'
        : undefined;
  const fits = (branches: Map<string, NonNullable<Pairing>>) =>
    situations.every((situation) => {
      const key = select(situation, [...branches.keys()]);
      const pairing = branches.get(key);
      return (
        samePairing(pairing, legacy(situation)) &&
        (pairing === undefined ||
          samePairing(pairing, { ...pairing, source: sourceKeyOf(key) }))
      );
    });
  if (!fits(candidate)) throw new UncarriedTranslation();
  let branches = candidate;
  for (const key of candidate.keys()) {
    if (key === 'other') continue;
    const without = new Map(branches);
    without.delete(key);
    if (fits(without)) branches = without;
  }
  return branches;
}

/** A plural or select element whose branches are `branches`, carried against `source`. */
function withBranches(
  target: Node,
  source: Node,
  branches: Map<string, NonNullable<Pairing>>,
  locale: string
): Node {
  const sourceBranches = branchesOf(source);
  const { c: _c, ...element } = target;
  return fromLegacyBranch({
    ...element,
    d: {
      ...(isNode(target.d) ? target.d : {}),
      b: Object.fromEntries(
        [...branches].map(([key, pairing]) => [
          key,
          carryChildren(
            pairing.target,
            pairing.source === undefined
              ? undefined
              : sourceBranches[pairing.source],
            locale
          ),
        ])
      ),
    },
  });
}

// The legacy renderer picked the translated and the source branch each by its own keys, and fell back to the translation's children.
function carryPlural(target: Node, source: Node, locale: string): Node {
  const targetBranches = branchesOf(target);
  const sourceBranches = branchesOf(source);
  const rules = new Intl.PluralRules(locale);
  const targetForms = Object.keys(targetBranches).filter((key) =>
    legacyPluralForms.has(key)
  );
  const sourceForms = Object.keys(sourceBranches).filter(
    (key) => key !== 'other' && legacyPluralForms.has(key)
  );
  const legacy = (n: number): Pairing => {
    const key = legacyPluralForm(n, targetForms, rules);
    const content = (key ? targetBranches[key] : undefined) ?? target.c;
    if (content == null) return undefined;
    const sourceKey = legacyPluralForm(n, sourceForms, rules) || 'other';
    return {
      target: content,
      source: Object.hasOwn(sourceBranches, sourceKey) ? sourceKey : undefined,
    };
  };
  const byCategory = new Map<string, number[]>();
  for (const n of counts) {
    const category = rules.select(n);
    byCategory.set(category, [...(byCategory.get(category) ?? []), n]);
  }
  const candidate = new Map<string, NonNullable<Pairing>>();
  for (const [category, categoryCounts] of byCategory) {
    const byCategoryOnly = categoryCounts.filter(
      (n) => !legacyExactCounts.has(n)
    );
    // Each category has a count, so one of the two lists does.
    const pairing = legacy((byCategoryOnly[0] ?? categoryCounts[0])!);
    for (const n of categoryCounts) {
      const exact = legacy(n);
      if (samePairing(exact, pairing)) continue;
      if (!legacyExactCounts.has(n)) throw new UncarriedTranslation();
      if (exact) candidate.set(`=${n}`, exact);
    }
    if (pairing) candidate.set(category, pairing);
  }
  const branches = fitBranches(
    counts,
    legacy,
    (n, keys) => getPluralForm(n, keys, [locale]),
    sourceBranches,
    candidate
  );
  return withBranches(target, source, branches, locale);
}

// The legacy renderer took the branch of the value from each side, and the translation's children when it had none.
function carrySelect(target: Node, source: Node, locale: string): Node {
  const targetBranches = branchesOf(target);
  const sourceBranches = branchesOf(source);
  const legacy = (value: string | undefined): Pairing => {
    const content =
      value !== undefined && Object.hasOwn(targetBranches, value)
        ? targetBranches[value]
        : target.c;
    if (content == null) return undefined;
    const sourceKey =
      value !== undefined && Object.hasOwn(sourceBranches, value)
        ? value
        : 'other';
    return {
      target: content,
      source: Object.hasOwn(sourceBranches, sourceKey) ? sourceKey : undefined,
    };
  };
  // undefined stands for every value neither side has a branch for.
  const values = [
    ...new Set([
      ...Object.keys(targetBranches),
      ...Object.keys(sourceBranches),
    ]),
    undefined,
  ];
  const candidate = new Map<string, NonNullable<Pairing>>();
  for (const value of values) {
    if (value === 'other') continue;
    const pairing = legacy(value);
    if (pairing) candidate.set(value ?? 'other', pairing);
  }
  const branches = fitBranches(
    values,
    legacy,
    (value, keys) =>
      value !== undefined && keys.includes(value) ? value : 'other',
    sourceBranches,
    candidate
  );
  return withBranches(target, source, branches, locale);
}

function bindVariable(node: Node, variables: Node[]): Node {
  const variable =
    typeof node.k === 'string'
      ? (only(variables, ({ k, i }) => k === node.k && i === node.i) ??
        only(variables, ({ k }) => k === node.k))
      : only(variables, ({ i }) => i === node.i);
  if (!variable) throw new UncarriedTranslation();
  return fromLegacyVariable(variable);
}

/** Content that neither renderer pairs with source content, so nothing binds. */
function carryUnpaired(content: unknown): unknown {
  return mapJsx(content, (node) =>
    isVariable(node) ? fromLegacyVariable(node) : fromLegacyBranch(node)
  );
}

function carryElement(target: Node, source: Node, locale: string): Node {
  const transformation = isNode(source.d) ? source.d.t : undefined;
  if (transformation === 'p') return carryPlural(target, source, locale);
  if (transformation === 'b') return carrySelect(target, source, locale);
  if (transformation !== undefined) throw new UncarriedTranslation();
  if (target.c === undefined) return target;
  return { ...target, c: carryChildren(target.c, source.c, locale) };
}

// Mirrors renderTranslatedChildren, which both renderers share outside branching elements.
function carryChildren(target: unknown, source: unknown, locale: string) {
  if (target == null || typeof target === 'string') return target;
  if (source == null) return carryUnpaired(target);
  if (Array.isArray(target)) {
    const sourceChildren = (Array.isArray(source) ? source : [source]).filter(
      isNode
    );
    const variables = sourceChildren.filter(isVariable);
    const elements = sourceChildren.filter((child) => !isVariable(child));
    return target.map((child: unknown) => {
      if (!isNode(child)) return child;
      if (isVariable(child)) return bindVariable(child, variables);
      const match = elements.find(({ i }) => i === child.i) ?? elements.shift();
      if (!match) throw new UncarriedTranslation();
      return carryElement(child, match, locale);
    });
  }
  if (!isNode(target) || !isNode(source)) return carryUnpaired(target);
  if (isVariable(target)) {
    return isVariable(source)
      ? fromLegacyVariable(source)
      : carryUnpaired(target);
  }
  return isVariable(source)
    ? carryUnpaired(target)
    : carryElement(target, source, locale);
}

/**
 * A legacy translation in `locale` as samsara writes it: each translated
 * branch is paired with the source branch the legacy renderer showed it with,
 * and each variable is the source variable it stood for there, bound by its
 * name and id, else its name, else its id. Undefined when a variable binds to
 * none or several, or the current renderer cannot pair the branches as the
 * legacy one did for every count and value.
 */
export function carryLegacyJsxTranslation(
  translation: unknown,
  legacySource: unknown,
  locale: string
): JsxChildren | undefined {
  try {
    return carryChildren(translation, legacySource, locale) as JsxChildren;
  } catch (error) {
    // Intl throws a RangeError for a locale that is not a valid tag.
    if (error instanceof UncarriedTranslation || error instanceof RangeError) {
      return undefined;
    }
    throw error;
  }
}

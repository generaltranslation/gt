import { isDeepStrictEqual } from 'node:util';
import type { JsxChildren } from '@generaltranslation/format';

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

/**
 * Maps every node of JSX children, or returns undefined when `map` does for
 * any node. A node's scope names the branching elements around it, since each
 * branch numbers its content from its element's id.
 */
function mapJsx(
  children: unknown,
  map: (node: Node, scope: string) => Node | undefined
): unknown {
  let failed = false;
  const visit = (child: unknown, scope: string): unknown => {
    if (Array.isArray(child)) return child.map((item) => visit(item, scope));
    if (!isNode(child)) return child;
    const mapped = map(child, scope);
    if (mapped === undefined) {
      failed = true;
      return child;
    }
    if (isVariable(mapped)) return mapped;
    const result: Node = { ...mapped };
    if ('c' in mapped) result.c = visit(mapped.c, scope);
    if (isNode(mapped.d) && isNode(mapped.d.b)) {
      const branchScope = `${scope}/${String(mapped.i)}`;
      result.d = {
        ...mapped.d,
        b: Object.fromEntries(
          Object.entries(mapped.d.b).map(([key, branch]) => [
            key,
            visit(branch, branchScope),
          ])
        ),
      };
    }
    return result;
  };
  const result = visit(children, '');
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

/** The legacy JSX children of a source as samsara writes them: the inverse of {@link toLegacyJsx}. */
export function fromLegacyJsx(children: unknown): unknown {
  return mapJsx(children, (node) =>
    isVariable(node) ? fromLegacyVariable(node) : fromLegacyBranch(node)
  );
}

/** Adds `value` under `key`, or null when the key already stands for another value. */
function addUnique<T>(map: Map<string, T | null>, key: string, value: T): void {
  const other = map.get(key);
  map.set(
    key,
    other === undefined || isDeepStrictEqual(other, value) ? value : null
  );
}

/**
 * A legacy translation as samsara writes it, with each variable replaced by
 * the source variable it stood for, as samsara writes that. A variable binds
 * within the branching elements around it, by its id when the source variable
 * there has its name, else by its name, as the legacy renderer found it.
 * Undefined when a variable stands for no source variable, or for two.
 */
export function carryLegacyJsxTranslation(
  translation: unknown,
  legacySource: unknown
): JsxChildren | undefined {
  const byName = new Map<string, Node | null>();
  const byId = new Map<string, Node | null>();
  mapJsx(legacySource, (node, scope) => {
    if (!isVariable(node)) return node;
    if (typeof node.k === 'string')
      addUnique(byName, `${scope}|${node.k}`, node);
    if (typeof node.i === 'number') addUnique(byId, `${scope}|${node.i}`, node);
    return node;
  });
  return mapJsx(translation, (node, scope) => {
    if (!isVariable(node)) return fromLegacyBranch(node);
    const sameId =
      typeof node.i === 'number' ? byId.get(`${scope}|${node.i}`) : undefined;
    const variable =
      typeof node.k !== 'string'
        ? sameId
        : sameId?.k === node.k
          ? sameId
          : byName.get(`${scope}|${node.k}`);
    return variable ? fromLegacyVariable(variable) : undefined;
  }) as JsxChildren | undefined;
}

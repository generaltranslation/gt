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

/** The legacy JSX children of a source as samsara writes them: the inverse of {@link toLegacyJsx}. */
export function fromLegacyJsx(children: unknown): unknown {
  return mapJsx(children, (node) => {
    if (!isVariable(node)) return fromLegacyBranch(node);
    if (node.k !== legacyVariableName(node)) return node;
    const { k: _k, ...variable } = node;
    return variable;
  });
}

function collectVariables(children: unknown): Node[] {
  const variables: Node[] = [];
  mapJsx(children, (node) => {
    if (isVariable(node)) variables.push(node);
    return node;
  });
  return variables;
}

/**
 * A legacy translation as samsara writes it, with each variable replaced by
 * the current source's variable it stood for. The legacy renderer found a
 * variable by its name, so the name decides, then the id. Undefined when a
 * variable stands for none of the source's.
 *
 * @param legacySource - The legacy source, which {@link fromLegacyJsx} turns into `source`.
 */
export function carryLegacyJsxTranslation(
  translation: unknown,
  legacySource: unknown,
  source: JsxChildren
): JsxChildren | undefined {
  const byName = new Map<string, number>();
  const ids = new Set<number>();
  for (const variable of collectVariables(legacySource)) {
    if (typeof variable.i !== 'number') continue;
    ids.add(variable.i);
    if (typeof variable.k === 'string' && !byName.has(variable.k)) {
      byName.set(variable.k, variable.i);
    }
  }
  const current = new Map<number, Node>();
  for (const variable of collectVariables(source)) {
    if (typeof variable.i === 'number') current.set(variable.i, variable);
  }
  return mapJsx(translation, (node) => {
    if (!isVariable(node)) return fromLegacyBranch(node);
    const id =
      typeof node.k === 'string'
        ? byName.get(node.k)
        : typeof node.i === 'number' && ids.has(node.i)
          ? node.i
          : undefined;
    return id === undefined ? undefined : current.get(id);
  }) as JsxChildren | undefined;
}

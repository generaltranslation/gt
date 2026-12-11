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

function isVariable(node: Node): boolean {
  return typeof node.v === 'string';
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

/**
 * Legacy JSX children, a source or a translation, as samsara writes them: the
 * inverse of {@link toLegacyJsx}. Undefined when a variable keeps a legacy name
 * that does not match its id.
 */
export function fromLegacyJsx(children: unknown): JsxChildren | undefined {
  return mapJsx(children, (node) => {
    if (isVariable(node)) {
      if (
        typeof node.k !== 'string' ||
        !node.k.startsWith(LEGACY_VARIABLE_PREFIX)
      ) {
        return node;
      }
      if (node.k !== legacyVariableName(node)) return undefined;
      const { k: _k, ...variable } = node;
      return variable;
    }
    if (isNode(node.d) && node.d.t === 'b') {
      return { ...node, t: 'Select', d: { ...node.d, t: 's' } };
    }
    return node;
  }) as JsxChildren | undefined;
}

// English's `one` category is ±1, which locales such as zh, ja and ko lack
const ONE = 'one';
const OTHER = 'other';
// The plural transformation of a <Plural> in JSX children
const JSX_PLURAL = 'p';

type Branches = Record<string, unknown>;

/**
 * The default locale's message, for a locale that has no translation of it.
 * Each `one` branch of a plural becomes the exact matches English means by it,
 * `=1` and `=-1` (moved by the plural's offset), so a locale whose rules have
 * no `one` category does not render "1 items". An exact match the message
 * already has is kept. Handles message trees and the plurals of JSX children,
 * at any depth.
 */
export function convertEnglishPluralFallback(value: unknown): unknown {
  if (Array.isArray(value)) {
    if (isPluralNode(value)) {
      const [name, kind, branches, offset] = value as [
        string,
        'plural',
        Branches,
        number | undefined,
      ];
      const converted = convertBranches(branches, offset ?? 0);
      return offset === undefined
        ? [name, kind, converted]
        : [name, kind, converted, offset];
    }
    if (isBranchingNode(value)) {
      const [name, kind, branches, ...rest] = value as [
        string,
        string,
        Branches,
        ...unknown[],
      ];
      return [name, kind, mapBranches(branches), ...rest];
    }
    if (isTagNode(value)) {
      return [value[0], value[1], convertEnglishPluralFallback(value[2])];
    }
    return value.map(convertEnglishPluralFallback);
  }
  if (isRecord(value)) {
    const data = isRecord(value.d) ? value.d : undefined;
    const branches = data && isRecord(data.b) ? data.b : undefined;
    const convertedData =
      data && branches
        ? {
            ...data,
            b:
              data.t === JSX_PLURAL
                ? convertBranches(branches, 0)
                : mapBranches(branches),
          }
        : data;
    const result: Record<string, unknown> = { ...value };
    if (convertedData !== undefined) result.d = convertedData;
    if ('c' in value) result.c = convertEnglishPluralFallback(value.c);
    return result;
  }
  return value;
}

function convertBranches(branches: Branches, offset: number): Branches {
  const converted: Branches = {};
  for (const [key, branch] of Object.entries(branches)) {
    const value = convertEnglishPluralFallback(branch);
    if (key !== ONE) {
      converted[key] = value;
      continue;
    }
    for (const exact of [`=${1 + offset}`, `=${offset - 1}`]) {
      if (!hasOwn(branches, exact) && !hasOwn(converted, exact)) {
        converted[exact] = value;
      }
    }
  }
  return converted;
}

function mapBranches(branches: Branches): Branches {
  return Object.fromEntries(
    Object.entries(branches).map(([key, branch]) => [
      key,
      convertEnglishPluralFallback(branch),
    ])
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A message tree's branches: an object whose branches are trees, with `other`. */
function isBranches(value: unknown): value is Branches {
  return (
    isRecord(value) &&
    hasOwn(value, OTHER) &&
    Object.values(value).every(
      (branch) => typeof branch === 'string' || Array.isArray(branch)
    )
  );
}

function isPluralNode(node: unknown[]): boolean {
  return (
    typeof node[0] === 'string' &&
    node[1] === 'plural' &&
    isBranches(node[2]) &&
    (node[3] === undefined || typeof node[3] === 'number')
  );
}

function isBranchingNode(node: unknown[]): boolean {
  return (
    typeof node[0] === 'string' &&
    (node[1] === 'select' || node[1] === 'selectordinal') &&
    isBranches(node[2])
  );
}

function isTagNode(node: unknown[]): boolean {
  return (
    node.length === 3 &&
    typeof node[0] === 'string' &&
    node[1] === 'tag' &&
    (typeof node[2] === 'string' || Array.isArray(node[2]))
  );
}

function hasOwn(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

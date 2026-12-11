import { JSONPath } from 'jsonpath-plus';
import JSONPointer from 'jsonpointer';
import type { DedupeFields, FieldMatcher, SkipFields } from '../adapter/types';

export function forEachMatchingField(
  documentId: string,
  document: Record<string, unknown>,
  fields: FieldMatcher[],
  callback: (result: {
    path: string;
    pointer: string;
    value: unknown;
    parent: Record<string, unknown> | unknown[];
    parentProperty: string;
  }) => void
): void {
  const applicable = fields.filter(
    (field) =>
      field.documentId === documentId ||
      field.documentId === undefined ||
      field.documentId === null
  );

  for (const entry of applicable) {
    if (!entry.fields) continue;

    for (const field of entry.fields) {
      const { property, type } = field;

      try {
        const results = JSONPath({
          json: document,
          path: property,
          resultType: 'all',
          flatten: true,
          wrap: true,
        });

        if (results && results.length > 0) {
          results.forEach(
            (result: {
              path: string;
              pointer: string;
              value: unknown;
              parent: Record<string, unknown> | unknown[];
              parentProperty: string;
            }) => {
              if (type !== undefined) {
                if (
                  typeof result.value === 'object' &&
                  result.value !== null &&
                  !Array.isArray(result.value) &&
                  (result.value as Record<string, unknown>)._type === type
                ) {
                  callback(result);
                }
              } else {
                callback(result);
              }
            }
          );
        }
      } catch (error) {
        console.warn(`Invalid JSONPath: ${property}`, error);
      }
    }
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

type FieldLocation = { parent: Record<string, unknown>; property: string };

/** Match array items by key; only the fill pass may create missing object parents. */
function counterpartValue(
  document: Record<string, unknown>,
  counterpart: Record<string, unknown>,
  segments: string[],
  created?: FieldLocation[]
): unknown {
  let node: unknown = document;
  let other: unknown = counterpart;
  for (const segment of segments) {
    if (Array.isArray(node) && Array.isArray(other)) {
      const item: unknown = node[Number(segment)];
      other = isRecord(item)
        ? other.find(
            (otherItem) => isRecord(otherItem) && otherItem._key === item._key
          )
        : other[Number(segment)];
      node = item;
    } else if (isRecord(node) && isRecord(other)) {
      node = node[segment];
      if (!Object.hasOwn(other, segment)) {
        // Sanity's shallow set leaves omitted top-level fields intact.
        if (other === counterpart) return undefined;
        if (!created || !isRecord(node) || segment === '__proto__')
          return undefined;
        other[segment] =
          typeof node._type === 'string' ? { _type: node._type } : {};
        created.push({ parent: other, property: segment });
      }
      other = other[segment];
    } else {
      return undefined;
    }
    if (other === undefined) return undefined;
  }
  return other;
}

const pathSegments = (path: string): string[] =>
  JSONPath.toPathArray(path).slice(1);

/** Gives each matching field the value the first `keepFrom` document holds in the same place, or deletes it. */
export function deleteMatchingFields(
  documentId: string,
  document: Record<string, unknown>,
  fields: FieldMatcher[],
  ...keepFrom: (Record<string, unknown> | undefined)[]
): void {
  const sources = keepFrom.filter((source) => source !== undefined);
  const arrayRemovals: Array<{ parent: unknown[]; index: number }> = [];

  forEachMatchingField(documentId, document, fields, (result) => {
    const segments = pathSegments(result.path);
    let kept: unknown;
    for (const source of sources) {
      kept = counterpartValue(document, source, segments);
      if (kept !== undefined) break;
    }
    if (kept !== undefined) {
      (result.parent as Record<string, unknown>)[result.parentProperty] =
        structuredClone(kept);
    } else if (Array.isArray(result.parent)) {
      arrayRemovals.push({
        parent: result.parent,
        index: Number(result.parentProperty),
      });
    } else {
      delete result.parent[result.parentProperty];
    }
  });

  // Splice array elements in reverse index order to avoid shifting indices
  arrayRemovals.sort((a, b) => b.index - a.index);
  for (const { parent, index } of arrayRemovals) {
    parent.splice(index, 1);
  }

  if (sources.length === 0) return;
  // Fields only a `keepFrom` document has never match above.
  const filled: FieldLocation[] = [];
  const created: FieldLocation[] = [];
  for (const source of sources) {
    forEachMatchingField(documentId, source, fields, (result) => {
      const parent = counterpartValue(
        source,
        document,
        pathSegments(result.path).slice(0, -1),
        created
      );
      if (isRecord(parent) && !Object.hasOwn(parent, result.parentProperty)) {
        parent[result.parentProperty] = structuredClone(result.value);
        filled.push({ parent, property: result.parentProperty });
      }
    });
  }

  // A positional rule can select a different array item in a `keepFrom` document.
  const selected = new Map<unknown, Set<string>>();
  forEachMatchingField(documentId, document, fields, (result) => {
    const properties = selected.get(result.parent) ?? new Set<string>();
    properties.add(result.parentProperty);
    selected.set(result.parent, properties);
  });
  for (const { parent, property } of filled) {
    if (!selected.get(parent)?.has(property)) delete parent[property];
  }
  for (const { parent, property } of created.reverse()) {
    const wrapper = parent[property];
    if (
      isRecord(wrapper) &&
      Object.keys(wrapper).every((key) => key === '_type')
    ) {
      delete parent[property];
    }
  }
}

export function applyDocuments(
  documentId: string,
  sourceDocument: Record<string, unknown>,
  targetDocument: Record<string, unknown>,
  ignore: FieldMatcher[],
  skip: SkipFields[] = [],
  dedupe: DedupeFields[] = [],
  localeId?: string
) {
  // Deep copy both documents so mutations (e.g. skip-field deletions) never affect the originals
  const mergedDocument = JSON.parse(JSON.stringify(sourceDocument));

  // Merge top-level properties of targetDocument
  const clonedTarget = JSON.parse(JSON.stringify(targetDocument));
  for (const [key, value] of Object.entries(clonedTarget)) {
    mergedDocument[key] = value;
  }

  // Export removes excluded strings, so insert them in source order before applying localized overrides.
  const omitted = new Map<unknown[], Map<number, string>>();
  forEachMatchingField(documentId, sourceDocument, ignore, (result) => {
    if (Array.isArray(result.parent) && typeof result.value === 'string') {
      const array = counterpartValue(
        sourceDocument,
        mergedDocument,
        pathSegments(result.path).slice(0, -1)
      );
      if (Array.isArray(array) && array.length < result.parent.length) {
        const entries = omitted.get(array) ?? new Map<number, string>();
        entries.set(Number(result.parentProperty), result.value);
        omitted.set(array, entries);
        return;
      }
    }
    JSONPointer.set(mergedDocument, result.pointer, result.value);
  });
  for (const [array, entries] of omitted) {
    for (const [index, value] of [...entries].sort(([a], [b]) => a - b)) {
      array.splice(index, 0, value);
    }
  }

  // Restore de-duped fields from the source document with a deterministic locale suffix.
  forEachMatchingField(documentId, sourceDocument, dedupe, (result) => {
    JSONPointer.set(
      mergedDocument,
      result.pointer,
      dedupeFieldValue(result.value, localeId)
    );
  });

  // Remove skip fields from merged document
  deleteMatchingFields(documentId, mergedDocument, skip);

  return mergedDocument;
}

function dedupeFieldValue(value: unknown, localeId?: string): unknown {
  if (!localeId) return value;

  if (typeof value === 'string') {
    return appendLocaleSuffix(value, localeId);
  }

  if (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof (value as Record<string, unknown>).current === 'string'
  ) {
    const slug = value as Record<string, unknown>;
    return {
      ...slug,
      current: appendLocaleSuffix(slug.current as string, localeId),
    };
  }

  return value;
}

function appendLocaleSuffix(value: string, localeId: string): string {
  if (!value) return value;

  const suffix = createLocaleSuffix(localeId);
  if (!suffix || value.endsWith(suffix)) return value;

  return `${value}${suffix}`;
}

function createLocaleSuffix(localeId: string): string {
  const normalized = localeId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return normalized ? `-${normalized}` : '';
}

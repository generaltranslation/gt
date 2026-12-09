type Value = Record<string, unknown>;

const isRecord = (value: unknown): value is Value =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const keyOf = (item: unknown): string | undefined =>
  isRecord(item) && typeof item._key === 'string' ? item._key : undefined;

const byKey = (items: unknown[]): Map<string, Value> => {
  const keyed = new Map<string, Value>();
  for (const item of items) {
    const key = keyOf(item);
    if (key !== undefined) keyed.set(key, item as Value);
  }
  return keyed;
};

const keepKeyed = (items: unknown, existingItems: unknown): unknown => {
  if (!Array.isArray(items) || !Array.isArray(existingItems)) return items;
  const existingByKey = byKey(existingItems);
  return items.map((item) => existingByKey.get(keyOf(item) ?? '') ?? item);
};

// A translated block is new text, so only its link targets and inline objects are kept.
const keepBlockValues = (block: Value, existing: Value): Value => {
  if (existing._type !== 'block') return block;
  const kept = { ...block };
  if (Array.isArray(block.markDefs)) {
    kept.markDefs = keepKeyed(block.markDefs, existing.markDefs);
  }
  if (Array.isArray(block.children) && Array.isArray(existing.children)) {
    const existingByKey = byKey(existing.children);
    kept.children = block.children.map((child) =>
      isRecord(child) && child._type !== 'span'
        ? (existingByKey.get(keyOf(child) ?? '') ?? child)
        : child
    );
  }
  return kept;
};

const keepArrayValues = (
  merged: unknown[],
  translated: unknown[],
  existing: unknown[]
): unknown[] => {
  if (translated.some((item) => typeof item === 'string')) return merged;
  const translatedByKey = byKey(translated);
  const existingByKey = byKey(existing);
  return merged.map((item) => {
    const key = keyOf(item);
    const existingItem = key === undefined ? undefined : existingByKey.get(key);
    if (!isRecord(item) || key === undefined || !existingItem) return item;
    const translatedItem = translatedByKey.get(key);
    if (!translatedItem) return existingItem;
    if (item._type === 'block') return keepBlockValues(item, existingItem);
    if (item._type === 'span') return item;
    return keepLocalizedValues(item, translatedItem, existingItem);
  });
};

const keepValue = (
  merged: unknown,
  translated: unknown,
  existing: unknown
): unknown => {
  if (typeof translated === 'string') return merged;
  if (Array.isArray(translated)) {
    return Array.isArray(merged) && Array.isArray(existing)
      ? keepArrayValues(merged, translated, existing)
      : merged;
  }
  if (isRecord(translated)) {
    return isRecord(merged) && isRecord(existing)
      ? keepLocalizedValues(merged, translated, existing)
      : merged;
  }
  return existing;
};

/**
 * `merged` is the source document with `translated` applied. Returns it with
 * every value that was not translated taken from `existing`, the translation
 * already in Sanity, wherever `existing` has one.
 */
export function keepLocalizedValues(
  merged: Value,
  translated: Value,
  existing: Value
): Value {
  const kept: Value = { ...merged };
  for (const [key, mergedValue] of Object.entries(merged)) {
    if (!Object.hasOwn(existing, key)) continue;
    kept[key] = keepValue(
      mergedValue,
      key.startsWith('_') ? undefined : translated[key],
      existing[key]
    );
  }
  return kept;
}

import * as react from 'react';
import type { GTSegmentProps } from '../utils/types';

export type CompactTranslations = [keys: string, values: string];

// Flight deduplicates by reference. Share the tuple within a render, keyed
// by both encoded columns so a caller can still mutate the original table.
function columns(keys: string, values: string): CompactTranslations {
  return [keys, values];
}

// React 18 has no cache export. Match AsyncConditionStore's optional lookup.
const cache = (react as Partial<typeof react>)['cache'.trim() as 'cache'];
const sharedColumns = cache ? /* @__PURE__ */ cache(columns) : columns;

// Small tables rarely save enough compressed bytes to offset the decoder.
const minimumEntries = 256;

export function encodeTranslations(
  translations: GTSegmentProps['translations']
): CompactTranslations | undefined {
  const keys = Reflect.ownKeys(translations);
  if (
    keys.length < minimumEntries ||
    Object.getPrototypeOf(translations) !== Object.prototype
  )
    return;

  const seen = new WeakSet<object>();
  const rows: { key: string; json: string }[] = [];
  for (const key of keys) {
    if (typeof key !== 'string' || !/^[0-9a-f]{16}$/.test(key)) return;
    const entry = Object.getOwnPropertyDescriptor(translations, key);
    if (!entry?.enumerable || !isJsonValue(entry.value, seen, 0)) return;
    rows.push({ key, json: JSON.stringify(entry.value) });
  }
  rows.sort((a, b) =>
    a.json === b.json ? (a.key < b.key ? -1 : 1) : a.json < b.json ? -1 : 1
  );

  // A binary Flight row makes Next base64-encode surrounding inline content too.
  let bytes = '';
  for (const { key } of rows) {
    bytes += wordBytes(key.slice(0, 8)) + wordBytes(key.slice(8));
  }
  return sharedColumns(
    btoa(bytes),
    '[' + rows.map((row) => row.json).join(',') + ']'
  );
}

function wordBytes(hex: string) {
  const word = parseInt(hex, 16);
  return String.fromCharCode(
    word >>> 24,
    (word >>> 16) & 255,
    (word >>> 8) & 255,
    word & 255
  );
}

// JSON can silently drop fields, coerce values or expand shared Flight references.
function isJsonValue(
  value: unknown,
  seen: WeakSet<object>,
  depth: number
): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean')
    return true;
  if (typeof value === 'number')
    return Number.isFinite(value) && !Object.is(value, -0);
  if (typeof value !== 'object' || depth > 100 || seen.has(value)) return false;
  seen.add(value);
  const array = Array.isArray(value);
  if (
    Object.getPrototypeOf(value) !==
    (array ? Array.prototype : Object.prototype)
  )
    return false;
  const keys = Reflect.ownKeys(value);
  if (array && keys.length !== value.length + 1) return false;
  let index = 0;
  for (const key of keys) {
    if (array && key === 'length') continue;
    if (typeof key !== 'string' || (array && key !== String(index++)))
      return false;
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !isJsonValue(field.value, seen, depth + 1))
      return false;
  }
  return true;
}

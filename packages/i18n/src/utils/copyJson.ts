/**
 * A deep copy of JSON-shaped data: every array and object is new, and every
 * string is shared. `structuredClone` does more for the same result. Where it
 * is native it also copies each string. In React Native it is a polyfill
 * written in JavaScript, which writes a record for every value and looks each
 * one up in a map on the way in and again on the way out, and that made
 * copying a catalog the slowest part of loading a locale there.
 */
export function copyJson<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(copyJson) as T;
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const entry = copyJson((value as Record<string, unknown>)[key]);
    if (key === '__proto__') {
      // Assigning to this key would set the prototype of the copy.
      Object.defineProperty(copy, key, {
        value: entry,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else {
      copy[key] = entry;
    }
  }
  return copy as T;
}

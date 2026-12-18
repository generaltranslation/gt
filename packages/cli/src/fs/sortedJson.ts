/** Formats JSON as `gt translate` writes downloaded translations: keys sorted, 2-space indent. */
export function sortJsonString(data: string): string {
  return JSON.stringify(JSON.parse(data), sortKeys, 2);
}

function sortKeys(_key: string, value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
}

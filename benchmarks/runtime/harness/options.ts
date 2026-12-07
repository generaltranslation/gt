export function parseCount(flag: string, value: string, minimum = 1): number {
  const count = Number(value);
  if (!Number.isInteger(count) || count < minimum) {
    throw new Error(
      `${flag} must be ${minimum > 0 ? 'a positive' : 'a non-negative'} integer, not ${value}`
    );
  }
  return count;
}

export function selectBenchmarkIds(
  available: string[],
  only?: string[]
): string[] {
  const unknown = (only ?? []).filter((id) => !available.includes(id));
  if (unknown.length > 0) {
    throw new Error(
      `Unknown benchmark ${unknown.join(', ')}; known: ${available.join(', ')}`
    );
  }
  return available.filter((id) => !only || only.includes(id));
}

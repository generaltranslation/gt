/** The value at an index the caller's own bookkeeping keeps in range. */
export function valueAt<T>(values: ArrayLike<T>, index: number): T {
  const value = values[index];
  if (value === undefined) throw createIndexError(values, index);
  return value;
}

// valueAt for the typed arrays of the hot loops: V8 slows down a read in one function that sees many array types.
export function float64At(values: Float64Array, index: number): number {
  const value = values[index];
  if (value === undefined) throw createIndexError(values, index);
  return value;
}

export function int32At(values: Int32Array, index: number): number {
  const value = values[index];
  if (value === undefined) throw createIndexError(values, index);
  return value;
}

export function uint8At(values: Uint8Array, index: number): number {
  const value = values[index];
  if (value === undefined) throw createIndexError(values, index);
  return value;
}

function createIndexError(values: ArrayLike<unknown>, index: number) {
  return new RangeError(`No value at index ${index} of ${values.length}`);
}

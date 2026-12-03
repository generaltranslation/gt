/** What a slot placeholder starts with, before its message's hash. */
export const SLOT_PLACEHOLDER_PREFIX = '@gt/slot:';

/** The string a call site passes until its chunk is rendered. */
export function createSlotPlaceholder(hash: string): string {
  return `${SLOT_PLACEHOLDER_PREFIX}${hash}`;
}

/**
 * `__gt[index]`, padded with spaces to `targetLength` so it takes the place
 * of a placeholder without moving any later column.
 */
export function formatPaddedSlotAccess(
  index: number,
  targetLength: number
): string {
  const access = `__gt[${index}]`;
  if (access.length > targetLength) {
    throw new RangeError(
      `Slot ${index} does not fit in ${targetLength} characters`
    );
  }
  return access.padEnd(targetLength, ' ');
}

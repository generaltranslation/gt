import { hashString } from './hashSource';

/** Each variant is uploaded as its own entry. */
export const MAX_MESSAGE_VARIANTS = 1000;

export function hashMessageVariants(hashes: string[]): string {
  return hashString(hashes.sort().join('-'));
}

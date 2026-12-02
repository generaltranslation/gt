import type { SpliceTranslationsState } from './resolveSpliceConfig';
import {
  SLOT_PLACEHOLDER_PATTERN,
  formatPaddedSlotAccess,
} from './slotPlaceholders';

/**
 * Replaces each slot placeholder of a rendered chunk with `__gt[k]`, padded
 * to the placeholder's length so no column moves and the chunk's source map
 * stays as it is. `k` is the place of the message's hash among the chunk's
 * hashes, sorted, so it follows from the chunk's content alone and not from
 * the order modules were compiled in. Records the chunk's hashes under
 * `chunkFileName`. Null when the chunk has no placeholder.
 *
 * `__gt` is left undeclared here: a minifier would rename a declaration and
 * join the header to the next line, so the header is written once the chunk
 * is minified (see emitSpliceBundle).
 */
export function replaceSlotPlaceholders(
  code: string,
  chunkFileName: string,
  state: SpliceTranslationsState
): { code: string; headerLine: string } | null {
  const found = new Set<string>();
  for (const match of code.matchAll(SLOT_PLACEHOLDER_PATTERN)) {
    found.add(match[2]);
  }
  if (!found.size) return null;
  const slotHashes = [...found].sort(compareStrings);
  const indexes = new Map(slotHashes.map((hash, index) => [hash, index]));
  const replaced = code.replace(
    SLOT_PLACEHOLDER_PATTERN,
    (placeholder: string, _quote: string, hash: string) =>
      formatPaddedSlotAccess(indexes.get(hash)!, placeholder.length)
  );
  state.chunkSlots.set(chunkFileName, slotHashes);
  return { code: replaced, headerLine: formatSpliceHeader(state, slotHashes) };
}

/**
 * A chunk with its header, `const __gt=[...];`, on a line of its own before
 * its code, and its placeholders replaced (see replaceSlotPlaceholders). The
 * header holds the default locale's messages. Null when the chunk has no
 * placeholder.
 */
export function rewriteSpliceChunk(
  code: string,
  chunkFileName: string,
  state: SpliceTranslationsState
): string | null {
  const rewritten = replaceSlotPlaceholders(code, chunkFileName, state);
  return rewritten && rewritten.headerLine + rewritten.code;
}

/** The header line of a chunk whose slots are `slotHashes`, in the default locale. */
export function formatSpliceHeader(
  state: SpliceTranslationsState,
  slotHashes: readonly string[]
): string {
  const defaultSlots = slotHashes.map(
    (hash) => state.slots.get(hash)?.defaultValue ?? null
  );
  return `${state.headerDeclaration}${stringifySlots(defaultSlots)};\n`;
}

const LINE_SEPARATORS = /[\u2028\u2029]/g;

/**
 * Slots as JSON on one line, which a header must be. JSON escapes line feeds
 * in strings; U+2028 and U+2029 are escaped too, as some tools end a line at
 * them.
 */
export function stringifySlots(slots: readonly unknown[]): string {
  const json = JSON.stringify(slots).replace(
    LINE_SEPARATORS,
    (separator) => `\\u${separator.charCodeAt(0).toString(16)}`
  );
  if (json.includes('\n') || json.includes('\r')) {
    throw new Error('A header of spliced translations holds a line break');
  }
  return json;
}

export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

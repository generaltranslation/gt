import {
  getSpliceEdgeSettings,
  type SpliceTranslationsState,
} from './resolveSpliceConfig';
import {
  SLOT_PLACEHOLDER_PREFIX,
  formatPaddedSlotAccess,
} from './slotPlaceholders';

const HEX_HASH = /^[0-9a-f]{16}$/;
const PLACEHOLDER_BODY_LENGTH = SLOT_PLACEHOLDER_PREFIX.length + 16;

type PlaceholderMatch = {
  start: number;
  end: number;
  hash: string;
};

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
  if (!code.includes(SLOT_PLACEHOLDER_PREFIX)) return null;
  const matches = findSlotPlaceholderMatches(code, state);
  if (!matches.length) return null;
  const slotHashes = [...new Set(matches.map((m) => m.hash))].sort(
    compareStrings
  );
  const indexes = new Map(slotHashes.map((hash, index) => [hash, index]));
  let replaced = '';
  let cursor = 0;
  for (const match of matches) {
    replaced += code.slice(cursor, match.start);
    replaced += formatPaddedSlotAccess(
      indexes.get(match.hash)!,
      match.end - match.start
    );
    cursor = match.end;
  }
  replaced += code.slice(cursor);
  state.chunkSlots.set(chunkFileName, slotHashes);
  return { code: replaced, headerLine: formatSpliceHeader(state, slotHashes) };
}

/**
 * Scans rendered JS linearly for quoted placeholder literals, skipping line
 * comments, block comments, and quoted object property keys.
 */
function findSlotPlaceholderMatches(
  code: string,
  state: SpliceTranslationsState
): PlaceholderMatch[] {
  const matches: PlaceholderMatch[] = [];
  const length = code.length;
  let i = 0;
  let prevNonWs = '';

  while (i < length) {
    const ch = code[i];

    if (ch === '/' && i + 1 < length) {
      const next = code[i + 1];
      if (next === '/') {
        i += 2;
        while (i < length && code[i] !== '\n' && code[i] !== '\r') i++;
        continue;
      }
      if (next === '*') {
        i += 2;
        while (i + 1 < length && !(code[i] === '*' && code[i + 1] === '/')) i++;
        i = Math.min(length, i + 2);
        continue;
      }
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      const start = i;
      const quote = ch;
      i++;
      let hasInterpolation = false;
      while (i < length) {
        const c = code[i];
        if (c === '\\') {
          i += 2;
          continue;
        }
        if (quote === '`' && c === '$' && code[i + 1] === '{') {
          hasInterpolation = true;
          i += 2;
          let depth = 1;
          while (i < length && depth > 0) {
            const inner = code[i];
            if (inner === '{') depth++;
            else if (inner === '}') depth--;
            else if (inner === '"' || inner === "'" || inner === '`') {
              i = skipQuoted(code, i);
              continue;
            }
            i++;
          }
          continue;
        }
        if (c === quote) {
          i++;
          break;
        }
        i++;
      }
      const end = i;
      if (
        !hasInterpolation &&
        end - start === PLACEHOLDER_BODY_LENGTH + 2 &&
        code.startsWith(SLOT_PLACEHOLDER_PREFIX, start + 1)
      ) {
        const hash = code.slice(
          start + 1 + SLOT_PLACEHOLDER_PREFIX.length,
          end - 1
        );
        if (HEX_HASH.test(hash) && state.slots.has(hash)) {
          const nextNonWs = peekNextNonWs(code, end);
          const isObjectKey =
            nextNonWs === ':' && (prevNonWs === '{' || prevNonWs === ',');
          if (!isObjectKey) {
            matches.push({ start, end, hash });
          }
        }
      }
      prevNonWs = quote;
      continue;
    }

    if (!isWhitespace(ch)) {
      prevNonWs = ch;
    }
    i++;
  }

  return matches;
}

function skipQuoted(code: string, start: number): number {
  const quote = code[start];
  let i = start + 1;
  while (i < code.length) {
    const c = code[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === quote) return i + 1;
    i++;
  }
  return code.length;
}

function peekNextNonWs(code: string, start: number): string {
  let i = start;
  while (i < code.length && isWhitespace(code[i])) i++;
  return i < code.length ? code[i] : '';
}

function isWhitespace(ch: string): boolean {
  return (
    ch === ' ' ||
    ch === '\t' ||
    ch === '\n' ||
    ch === '\r' ||
    ch === '\f' ||
    ch === '\v'
  );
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
  return `${getSpliceEdgeSettings(state).headerDeclaration}${stringifySlots(defaultSlots)};\n`;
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

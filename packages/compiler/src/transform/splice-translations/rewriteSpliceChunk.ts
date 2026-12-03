import { createHash } from 'node:crypto';
import { parse, type ParserPlugin } from '@babel/parser';
import {
  getSpliceEdgeSettings,
  type SpliceTranslationsState,
} from './resolveSpliceConfig';
import {
  SLOT_PLACEHOLDER_PREFIX,
  formatPaddedSlotAccess,
} from './slotPlaceholders';

const HEX_HASH = /^[0-9a-f]{16}$/;

const CHUNK_SYNTAX_PLUGINS: ParserPlugin[] = [
  'importAttributes',
  'deprecatedImportAssert',
  'explicitResourceManagement',
  'deferredImportEvaluation',
  'sourcePhaseImports',
];

type PlaceholderMatch = {
  start: number;
  end: number;
  hash: string;
};

type BabelToken = {
  type: { label?: string };
  value?: unknown;
  start: number;
  end: number;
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
 * Finds quoted placeholder literals using Babel's JS parser tokens so regex
 * literals, comments, template expressions, and quoted object keys are handled
 * with full JS lexical accuracy.
 */
function findSlotPlaceholderMatches(
  code: string,
  state: SpliceTranslationsState
): PlaceholderMatch[] {
  const tokens = tokenizeChunk(code);
  const matches: PlaceholderMatch[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const label = token.type.label;
    let rawValue: string | undefined;
    let start = token.start;
    let end = token.end;
    let prevToken = tokens[i - 1];
    let nextToken = tokens[i + 1];

    if (label === 'string' && typeof token.value === 'string') {
      rawValue = token.value;
    } else if (
      label === 'template' &&
      typeof token.value === 'string' &&
      prevToken?.type.label === '`' &&
      nextToken?.type.label === '`'
    ) {
      rawValue = token.value;
      start = prevToken.start;
      end = nextToken.end;
      prevToken = tokens[i - 2];
      nextToken = tokens[i + 2];
    } else {
      continue;
    }

    if (!rawValue.startsWith(SLOT_PLACEHOLDER_PREFIX)) continue;
    const hash = rawValue.slice(SLOT_PLACEHOLDER_PREFIX.length);
    if (!HEX_HASH.test(hash) || !state.slots.has(hash)) continue;

    const isObjectKey =
      nextToken?.type.label === ':' &&
      (prevToken?.type.label === '{' || prevToken?.type.label === ',');
    if (isObjectKey) continue;

    matches.push({ start, end, hash });
  }

  return matches;
}

/** A rendered chunk keeps syntax Rollup does not lower, such as decorators and `assert` import attributes. */
export function parseChunkAst(code: string, tokens = false) {
  const parseWith = (decorators: ParserPlugin) =>
    parse(code, {
      sourceType: 'module',
      tokens,
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
      plugins: [decorators, 'decoratorAutoAccessors', ...CHUNK_SYNTAX_PLUGINS],
    });
  try {
    return parseWith('decorators');
  } catch (error) {
    try {
      return parseWith('decorators-legacy');
    } catch {
      throw error;
    }
  }
}

function tokenizeChunk(code: string): BabelToken[] {
  return (parseChunkAst(code, true).tokens ?? []) as BabelToken[];
}

/** 96-bit SHA-256 base64url layout signature of a chunk's sorted slot hashes. */
export function computeChunkId(slotHashes: readonly string[]): string {
  return createHash('sha256')
    .update(slotHashes.join('\n'))
    .digest('base64url')
    .slice(0, 16);
}

/**
 * A chunk with its header on a line of its own before its code, and its
 * placeholders replaced (see replaceSlotPlaceholders). The header holds the
 * default locale's messages. Null when the chunk has no placeholder.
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
  const edge = getSpliceEdgeSettings(state);
  const defaultSlots = slotHashes.map(
    (hash) => state.slots.get(hash)?.defaultValue ?? null
  );
  const json = stringifySlots(defaultSlots);
  if (edge.liveSwitch) {
    const id = computeChunkId(slotHashes);
    return `${edge.headerDeclaration}${edge.liveSwitch.callee}(${JSON.stringify(id)},${JSON.stringify(state.defaultLocale)},${json});\n`;
  }
  return `${edge.headerDeclaration}${json};\n`;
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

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

type BabelToken = {
  type: { label: string };
  value: unknown;
  start: number;
  end: number;
};

const HEX_HASH = /^[0-9a-f]{16}$/;
const CHUNK_SYNTAX_PLUGINS: ParserPlugin[] = [
  'importAttributes',
  ['importAttributes', { deprecatedAssertSyntax: true }],
  'explicitResourceManagement',
];
const LINE_SEPARATORS = /[\u2028\u2029]/g;

export type ReplacedChunkSlots = { code: string; headerLine: string };

/**
 * Replaces every `@gt/slot:<hash>` literal in a rendered chunk with a padded
 * `__gt[index]` slot read, preserving column offsets for source maps.
 */
export function replaceSlotPlaceholders(
  code: string,
  chunkFileName: string,
  state: SpliceTranslationsState
): ReplacedChunkSlots | null {
  if (!code.includes(SLOT_PLACEHOLDER_PREFIX)) return null;
  const tokens = (parseChunkAst(code, true).tokens ?? []) as BabelToken[];
  const matches: Array<{ start: number; end: number; hash: string }> = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    let rawValue: string | undefined;
    let { start, end } = token;
    let prev = tokens[i - 1];
    let next = tokens[i + 1];

    if (token.type.label === 'string' && typeof token.value === 'string') {
      rawValue = token.value;
    } else if (
      token.type.label === 'template' &&
      typeof token.value === 'string' &&
      prev?.type.label === '`' &&
      next?.type.label === '`'
    ) {
      rawValue = token.value;
      start = prev.start;
      end = next.end;
      prev = tokens[i - 2];
      next = tokens[i + 2];
    } else {
      continue;
    }
    if (!rawValue.startsWith(SLOT_PLACEHOLDER_PREFIX)) continue;
    const hash = rawValue.slice(SLOT_PLACEHOLDER_PREFIX.length);
    if (!HEX_HASH.test(hash) || !state.slots.has(hash)) continue;
    if (
      next?.type.label === ':' &&
      (prev?.type.label === '{' || prev?.type.label === ',')
    ) {
      continue;
    }
    matches.push({ start, end, hash });
  }
  if (!matches.length) return null;

  const slotHashes = [...new Set(matches.map((m) => m.hash))].sort(
    compareStrings
  );
  const indexes = new Map(slotHashes.map((h, idx) => [h, idx]));
  let replaced = '';
  let cursor = 0;
  for (const { start, end, hash } of matches) {
    replaced +=
      code.slice(cursor, start) +
      formatPaddedSlotAccess(indexes.get(hash)!, end - start);
    cursor = end;
  }
  replaced += code.slice(cursor);
  state.chunkSlots.set(chunkFileName, slotHashes);
  return {
    code: replaced,
    headerLine: formatSpliceHeader(state, slotHashes, chunkFileName),
  };
}

export function parseChunkAst(code: string, tokens = false) {
  const run = (decorators: ParserPlugin) =>
    parse(code, {
      sourceType: 'module',
      tokens,
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
      plugins: [decorators, 'decoratorAutoAccessors', ...CHUNK_SYNTAX_PLUGINS],
    });
  try {
    return run('decorators');
  } catch (error) {
    try {
      return run('decorators-legacy');
    } catch {
      throw error;
    }
  }
}

export const computeChunkId = (
  slotHashes: readonly string[],
  chunkFileName = ''
) =>
  createHash('sha256')
    .update(chunkFileName)
    .update('\0')
    .update(slotHashes.join('\n'))
    .digest('base64url')
    .slice(0, 16);

export function rewriteSpliceChunk(
  code: string,
  chunkFileName: string,
  state: SpliceTranslationsState
): string | null {
  const rewritten = replaceSlotPlaceholders(code, chunkFileName, state);
  return rewritten && rewritten.headerLine + rewritten.code;
}

export function formatSpliceHeader(
  state: SpliceTranslationsState,
  slotHashes: readonly string[],
  chunkFileName = ''
): string {
  const edge = getSpliceEdgeSettings(state);
  const defaultSlots = slotHashes.map(
    (hash) => state.slots.get(hash)?.defaultValue ?? null
  );
  return `${edge.headerDeclaration}${edge.callee}(${JSON.stringify(computeChunkId(slotHashes, chunkFileName))},${stringifySlots(defaultSlots)});\n`;
}

export function stringifySlots(slots: readonly unknown[]): string {
  const json = JSON.stringify(slots).replace(
    LINE_SEPARATORS,
    (sep) => `\\u${sep.charCodeAt(0).toString(16)}`
  );
  if (json.includes('\n') || json.includes('\r')) {
    throw new Error('A header of spliced translations holds a line break');
  }
  return json;
}

export const compareStrings = (a: string, b: string) =>
  a < b ? -1 : a > b ? 1 : 0;

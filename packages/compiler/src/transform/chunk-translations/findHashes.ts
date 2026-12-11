// The hash of a call site, in each form the compiler writes it there: the
// `$_hash` option of a `t` template, the `$_hash` of a precomputed message,
// and the `_hash` prop of a <T>. Any other compiled shape (such as a
// precomputed <T>) must extend this pattern, or those messages leave the
// files.
const HASH = '[0-9a-f]{16}';
export const HASH_ARGUMENT = new RegExp(
  `[{,]\\s*["']?\\$?_hash["']?\\s*:\\s*(["'\`])(${HASH})\\1`,
  'g'
);
const HASH_TOKEN = new RegExp(`(?<![0-9a-f])${HASH}(?![0-9a-f])`, 'g');
const STRING = `"(?:[^"\\\\\\n]|\\\\[\\s\\S])*"|'(?:[^'\\\\\\n]|\\\\[\\s\\S])*'`;
const TEXT_TEMPLATE = '`(?:[^`\\\\$]|\\\\[\\s\\S]|\\$(?!\\{))*`';
const TEMPLATE_HEAD = '`(?:[^`\\\\$]|\\\\[\\s\\S]|\\$(?!\\{))*(?:`|\\$\\{)';
const HASH_KEY = `["']?\\$_hash["']?\\s*:\\s*(["'])(${HASH})\\1`;
// `$_t: 1`, which gt-next's SWC plugin writes on a t template, or the
// `$_tree` of a precomputed t
const T_SITE = new RegExp(
  `${HASH_KEY}\\s*,\\s*(?:["']?\\$_t["']?\\s*:\\s*1\\s*\\}\\s*\\)\\s*(${TEMPLATE_HEAD})|["']?\\$_tree["']?\\s*:\\s*(\\[\\s*)?(${STRING}|${TEXT_TEMPLATE}|\\[)?)`,
  'g'
);
const PINNED = new RegExp(
  `${HASH_KEY}(?!\\s*,\\s*["']?\\$_t(?:ree)?["']?\\s*:)`,
  'g'
);
// A quote that an odd run of backslashes escapes starts no literal: read from
// there, each escaped quote of a long string would re-read the rest of it.
const LITERALS = new RegExp(
  `(?<!(?<!\\\\)\\\\(?:\\\\\\\\)*)(?=(${STRING}|${TEMPLATE_HEAD}))`,
  'g'
);
// What can precede a template only when no message reader tags it: punctuation,
// a block, a string, an escape, or a reserved word such as `return` (never
// `of`, `await` or `yield`, which a minifier may use as a tag's name)
const UNTAGGED =
  /(?:[([{"',;:?=+\-*%!~&|^<>\\]|(?<!\\u\{[\da-fA-F]+)\}|(?<=[^\p{ID_Continue}$.#])(?:case|delete|do|else|in|instanceof|return|throw|typeof|void))\s*$/u;
const ESCAPE =
  /\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(\r\n|[\s\S]))|\r\n?/g;
const ESCAPED: Record<string, string> = {
  n: '\n',
  r: '\r',
  t: '\t',
  b: '\b',
  f: '\f',
  v: '\v',
  0: '\0',
};

/** A message's text before its first value, and whether it has a value. */
export type MessageHead = { text: string; open: boolean };

/**
 * A quoted string or a template head, without its quotes, as the engine reads
 * it, or nothing for a tagged template whose escapes leave it no text.
 */
function cook(literal: string): MessageHead | undefined {
  const open = literal[0] === '`' && literal.endsWith('${');
  const raw = literal.slice(1, open ? -2 : -1);
  let valid = true;
  const text = raw.replace(ESCAPE, (match, point, unit, byte, char) => {
    if (match[0] === '\r') return '\n';
    const code = parseInt(point ?? unit ?? byte, 16);
    if (code > 0x10ffff) valid = false;
    else if (code >= 0) return String.fromCodePoint(code);
    return /^(?:\r\n|[\n\r\u2028\u2029])$/.test(char)
      ? ''
      : (ESCAPED[char] ?? char);
  });
  return valid ? { text, open } : undefined;
}

/**
 * The hashes of the <T> call sites in code a bundler wrote, sorted: the
 * `_hash` props, without the `$_hash` of `t` and `msg` templates.
 */
export function findJsxHashes(code: string): string[] {
  const found = new Set<string>();
  for (const { 0: written, 2: hash } of code.matchAll(HASH_ARGUMENT)) {
    if (hash !== undefined && !written.includes('$')) found.add(hash);
  }
  return [...found].sort();
}

/** Every run of exactly as many hex characters as a hash in code, whatever surrounds it. */
export function findHashTokens(code: string): string[] {
  return code.match(HASH_TOKEN) ?? [];
}

/**
 * The hashes of the t templates in code a bundler wrote, each with the head of
 * its message: those gt-next's SWC plugin marks with `$_t`, which no value
 * before the first text-free value extends, and precomputed ones that start
 * with a literal or a value.
 */
export function findTemplateHashes(code: string): [string, MessageHead][] {
  return Array.from(code.matchAll(T_SITE)).flatMap(
    ([, , hash, head, array, first]): [string, MessageHead][] => {
      const literal = head ?? (first === '[' ? '""' : first);
      const cooked = literal && cook(literal);
      if (!cooked || hash === undefined) return [];
      if (head || !array) return [[hash, cooked]];
      return [[hash, { text: cooked.text, open: true }]];
    }
  );
}

/**
 * The `$_hash` of every other call site in code a bundler wrote: of a `msg`,
 * which `m()` renders away from it, or of a call site written by an older or
 * other compiler.
 */
export function findPinnedHashes(code: string): string[] {
  return Array.from(code.matchAll(PINNED)).flatMap(({ 2: hash }) =>
    hash === undefined ? [] : [hash]
  );
}

/**
 * What each call site that hashes its message at runtime in code a bundler
 * wrote may read: the text of each string and of each template without values,
 * and the head of each template with values that a tag may precede, whose
 * values may add text. Everything that only looks like one, inside a string or
 * a comment, is read too, and the t templates of findTemplateHashes are not.
 */
export function findMessageReaders(code: string): {
  texts: Set<string>;
  heads: Set<string>;
} {
  const texts = new Set<string>();
  const heads = new Set<string>();
  const rest = code.replace(T_SITE, '');
  for (const match of rest.matchAll(LITERALS)) {
    const literal = match[1];
    if (literal === undefined) continue;
    const cooked = cook(literal);
    if (!cooked?.open) {
      if (cooked) texts.add(cooked.text);
      continue;
    }
    const before = rest.slice(Math.max(0, match.index - 64), match.index);
    if (!UNTAGGED.test(before)) heads.add(cooked.text);
  }
  return { texts, heads };
}

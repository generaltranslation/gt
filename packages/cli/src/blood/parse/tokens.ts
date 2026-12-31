import { createDiagnosticMessage } from 'generaltranslation/diagnostics';

export type Token = {
  text: string;
  start: number;
  end: number;
  body?: Token[];
  parts?: (string | Token[])[];
};

export type Fail = (
  message: string,
  fix?: string,
  at?: Token,
  details?: string
) => never;

export function startsWith(tokens: Token[], i: number, ...words: string[]) {
  return words.every((word, j) => tokens[i + j]?.text === word);
}

declare const literalText: unique symbol;
export type LiteralText = string & { readonly [literalText]: true };

// Only the lexer can establish that the entire expression is static text.
export function literal(
  token?: Token,
  continuation?: Token
): LiteralText | undefined {
  const parts = token?.parts;
  return !continuation && parts?.length === 1 && typeof parts[0] === 'string'
    ? (parts[0] as LiteralText)
    : undefined;
}

function location(source: string, offset: number) {
  const lines = source.slice(0, offset).split('\n');
  return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
}

// Source diagnostics already identify the failing file and need no outer error prefix.
export class BloodSourceError extends Error {}

export function bloodError(
  file: string,
  source: string,
  at: number,
  whatHappened: string,
  fix?: string,
  details?: string
) {
  const { line, column } = location(source, at);
  return new BloodSourceError(
    `${file} (${line}:${column}): ${createDiagnosticMessage({ whatHappened, fix, details })}`
  );
}

export function bindsT(pattern: Token | undefined): boolean {
  if (!pattern) return false;
  if (pattern.text === 't') return true;
  return (
    pattern.body?.some((part, i, fields) => {
      if (
        part.text === 't' &&
        (fields[i + 1]?.text === ':' || fields[i - 1]?.text === '.')
      )
        return false;
      return bindsT(part);
    }) ?? false
  );
}

export function armBindsT(tokens: Token[], arrow: number) {
  // A guard follows the pattern, while a closure parameter can have a type.
  // The first closure parameter can precede several comma-separated parameters.
  if (tokens.findIndex((token) => token.text === '=>') === arrow) {
    for (let i = 0; i < arrow; i++) {
      if (tokens[i]?.text === 'if') break;
      if (
        tokens[i]?.text === 't' &&
        tokens[i - 1]?.text !== '.' &&
        [',', ':'].includes(tokens[i + 1]?.text ?? '')
      )
        return true;
    }
  }
  let end = arrow;
  for (let i = arrow - 1; i >= 0; i--) {
    const word = tokens[i]!.text;
    if (word === '=>' || word === ',') break;
    if (word === 'if') end = i;
    if (word === ':' && tokens[i - 1]?.text === 't') return true;
  }
  return tokens[end - 2]?.text !== '.' && bindsT(tokens[end - 1]);
}

const pairs = new Map([
  ['(', ')'],
  ['[', ']'],
  ['{', '}'],
]);
const escapes: Readonly<Record<string, string>> = {
  n: '\n',
  r: '\r',
  t: '\t',
  '0': '\0',
  '\\': '\\',
  '"': '"',
  "'": "'",
};

// Keep balanced groups intact so commas, braces and nested strings in expressions stay local.
export function tokenizeBlood(file: string, source: string): Token[] {
  const lexeme =
    /\s+|\/\/[^\n]*|br#*"|r#*"|b"|"""|"[^"$\\]*"|"|'(?:\\.|[^'\\])*'|(?:r#)?[\p{ID_Start}_]\p{ID_Continue}*|\d[\d_]*|=>|./uy;
  const interpolationName = /[\p{ID_Start}_]\p{ID_Continue}*/uy;
  let at = 0;

  function decode(text: string, start: number, bytes: boolean) {
    return text.replace(
      /\\(x[\da-fA-F]{2}|u\{[\da-fA-F]+\}|[\s\S])/g,
      (_, escape: string) => {
        const decoded = escapes[escape];
        if (decoded !== undefined) return decoded;
        const hex = escape.startsWith('x') && escape.length === 3;
        const unicode = escape.startsWith('u{');
        if (hex || unicode) {
          const value = parseInt(
            hex ? escape.slice(1) : escape.slice(2, -1),
            16
          );
          const max = hex ? (bytes ? 255 : 127) : 0x10ffff;
          if (value <= max && !(value >= 0xd800 && value <= 0xdfff))
            return String.fromCodePoint(value);
        }
        throw bloodError(
          file,
          source,
          start,
          'Invalid escape in Blood string',
          escape === '$' ? 'Write $$ for a literal dollar sign' : undefined
        );
      }
    );
  }

  function stringParts(open: string, start: number): (string | Token[])[] {
    const block = open === '"""';
    const raw = open.includes('r');
    const bytes = open.startsWith('b');
    const close = raw
      ? '"' + open.slice(open.indexOf('r') + 1, -1)
      : block
        ? open
        : '"';
    const parts: (string | Token[])[] = [];
    if (block && source[at] !== '\n' && !source.startsWith('\r\n', at))
      throw bloodError(
        file,
        source,
        start,
        'A Blood block string must start with a newline'
      );
    let text = '';
    while (at < source.length) {
      if (source.startsWith(close, at)) {
        if (raw) {
          at += close.length;
          return [text];
        }
        if (block) {
          // Strip physical indentation before decoding escaped newlines.
          const indent = source.slice(source.lastIndexOf('\n', at - 1) + 1, at);
          if (!/^[ \t]*$/.test(indent))
            throw bloodError(
              file,
              source,
              at,
              'A Blood block string must close on its own line'
            );
          text = text
            .slice(0, text.length - indent.length)
            .replace(/\r?\n$/, '');
          parts.push(text);
          for (const [i, part] of parts.entries()) {
            if (typeof part !== 'string') continue;
            const stripped = part.replace(
              /\r?\n([ \t]*)/g,
              (line: string, space: string, index: number) => {
                if (space.startsWith(indent))
                  return '\n' + space.slice(indent.length);
                const rest = part.slice(index + line.length);
                if (/^\r?\n/.test(rest) || (!rest && i === parts.length - 1))
                  return '\n';
                throw bloodError(
                  file,
                  source,
                  start,
                  'Blood block string indentation does not match its closing line'
                );
              }
            );
            parts[i] = i ? stripped : stripped.replace(/^\n/, '');
          }
        } else parts.push(text);
        at += close.length;
        return parts.map((part) =>
          typeof part === 'string' ? decode(part, start, bytes) : part
        );
      }
      const char = source.charAt(at++);
      if (!raw && char === '\\') {
        text += char + source.charAt(at++);
      } else if (!raw && !bytes && char === '$') {
        if (source[at] === '$') {
          text += '$';
          at++;
        } else if (source[at] === '{') {
          const start = at++;
          parts.push(text, group(start, '}'));
          text = '';
        } else {
          interpolationName.lastIndex = at;
          const name = interpolationName.exec(source)?.[0];
          if (!name) {
            text += char;
            continue;
          }
          const start = at;
          at += name.length;
          parts.push(text, [{ text: name, start, end: at }]);
          text = '';
        }
      } else text += char;
    }
    throw bloodError(file, source, start, 'Unclosed Blood string');
  }

  function group(from: number, close?: string): Token[] {
    const tokens: Token[] = [];
    while (at < source.length) {
      lexeme.lastIndex = at;
      const text = lexeme.exec(source)?.[0];
      if (!text) throw bloodError(file, source, at, 'Invalid Blood token');
      const start = at;
      at += text.length;
      if (text === close) return tokens;
      if (text[0] === '"' && text.length > 1 && text !== '"""') {
        tokens.push({ text: '"', start, end: at, parts: [text.slice(1, -1)] });
        continue;
      }
      if (text === '/' && source[at] === '*')
        throw bloodError(
          file,
          source,
          start,
          'Blood does not support block comments',
          'Use // for each comment line'
        );
      if (/^\s|^\/\//.test(text)) continue;
      if (text === ')' || text === ']' || text === '}')
        throw bloodError(
          file,
          source,
          start,
          `Unexpected ${text} in Blood source`
        );
      const end = pairs.get(text);
      if (end) {
        const body = group(start, end);
        tokens.push({ text, start, end: at, body });
      } else if (text.endsWith('"')) {
        const parts = stringParts(text, start);
        tokens.push(
          text.startsWith('b')
            ? { text, start, end: at }
            : { text: '"', start, end: at, parts }
        );
      } else {
        const name = text[0] === 'r' && text[1] === '#' ? text.slice(2) : text;
        tokens.push({ text: name, start, end: at });
      }
    }
    if (close)
      throw bloodError(file, source, from, `Missing ${close} in Blood source`);
    return tokens;
  }

  return group(0);
}

import type { Updates } from 'generaltranslation';
import {
  bloodError,
  literal,
  startsWith,
  tokenizeBlood,
  type Token,
} from './tokens.js';
import { messageVariants } from './derive.js';

type Site = {
  start: number;
  end: number;
  name?: string;
  texts: string[];
  rich: boolean;
  metadata: Updates[number]['metadata'];
};

function attributes(
  tokens: Token[],
  fail: (reason: string) => never
): Site['metadata'] {
  const metadata: Site['metadata'] = {};
  const seen = new Set<string>();
  for (let i = 0; i < tokens.length;) {
    const key = tokens[i]?.text;
    const value = tokens[i + 2];
    if (!key || tokens[i + 1]?.text !== ':' || !value || seen.has(key))
      return fail('Invalid or duplicate @gt.Messages option');
    seen.add(key);
    const str = literal(value);
    if ((key === 'context' || key === 'id') && str) metadata[key] = str;
    else if (
      key === 'requires_review' &&
      ['true', 'false'].includes(value.text)
    )
      metadata.requiresReview = value.text === 'true';
    else if (key === 'max_chars' && /^\d[\d_]*$/.test(value.text)) {
      const max = Number(value.text.replaceAll('_', ''));
      if (!Number.isSafeInteger(max) || max < 1)
        return fail('max_chars must be a positive integer');
      metadata.maxChars = max;
    } else return fail(`Invalid @gt.Messages option or value for ${key}`);
    i += 3;
    if (tokens[i]?.text === ',') i++;
  }
  return metadata;
}

export function findBloodMessages(file: string, source: string): Site[] {
  const sites: Site[] = [];
  const failAt =
    (start: number) =>
    (reason: string, fix?: string): never => {
      throw bloodError(file, source, start, reason, fix);
    };

  function fields(tokens: Token[]) {
    for (let i = 0; i < tokens.length;) {
      // The loop starts at the first annotation or token of a field.
      const start = tokens[i]!.start;
      const fail = failAt(start);
      let metadata: Site['metadata'] = {};
      if (startsWith(tokens, i, '@', 'gt', '.', 'Messages', '(')) {
        metadata = attributes(tokens[i + 4]?.body ?? [], fail);
        i += 5;
      }
      if (tokens[i]?.text === 'pub') i++;
      const name = tokens[i]?.text;
      const value = tokens[i + 4];
      const text = literal(value);
      if (
        !name ||
        !startsWith(tokens, i + 1, ':', 'str', '=') ||
        !value ||
        text === undefined
      )
        return fail(
          'Each @derive(gt.Messages) field must be a str with a literal default'
        );
      sites.push({
        start,
        end: value.end,
        name,
        texts: [text],
        rich: false,
        metadata,
      });
      i += 5;
      if (tokens[i]?.text === ',') i++;
    }
  }

  function walk(tokens: Token[]) {
    for (const [i, token] of tokens.entries()) {
      const { start } = token;
      if (token.text === '@' && startsWith(tokens, i + 1, 'derive', '(')) {
        const traits = tokens[i + 2]?.body ?? [];
        if (
          traits.some((_, j) => startsWith(traits, j, 'gt', '.', 'Messages'))
        ) {
          let j = i + 3;
          if (tokens[j]?.text === 'pub') j++;
          const block = tokens[j + 2];
          if (
            tokens[j]?.text !== 'struct' ||
            block?.text !== '{' ||
            !block.body
          )
            return failAt(start)(
              'Apply @derive(gt.Messages) to a non-generic struct'
            );
          fields(block.body);
        }
      }

      if (
        token.text === 'messages' &&
        tokens[i + 1]?.text === '.' &&
        tokens[i - 1]?.text !== '.'
      ) {
        const helper = tokens[i + 2]?.text;
        const call = tokens[i + 3];
        if (
          (helper === 't' || helper === 'T' || helper === 'msg') &&
          call?.text === '(' &&
          call.body
        ) {
          const fail = failAt(start);
          const args = call.body;
          const comma = args.findIndex((arg) => arg.text === ',');
          if (helper !== 'msg' && comma < 1)
            fail(`messages.${helper} needs a locale and a message`);
          const expression = args.slice(
            helper === 'msg' ? 0 : comma + 1,
            args.at(-1)?.text === ',' ? -1 : undefined
          );
          const text =
            expression.length === 1 ? literal(expression[0]) : undefined;
          const texts =
            text === undefined
              ? messageVariants(expression, source, fail)
              : [text];
          sites.push({
            start,
            end: call.end,
            texts,
            rich: helper === 'T',
            metadata: {},
          });
        }
      }
      if (token.body) {
        if (
          token.text === '{' &&
          (startsWith(tokens, i - 2, 'test', '"') ||
            startsWith(tokens, i - 3, 'test', '"', '('))
        )
          continue;
        walk(token.body);
      }
      if (!token.parts || token.parts.length === 1) continue;
      for (const part of token.parts) {
        if (typeof part !== 'string') walk(part);
      }
    }
  }
  walk(tokenizeBlood(file, source));
  return sites;
}

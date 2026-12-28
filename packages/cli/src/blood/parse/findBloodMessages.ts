import type { Updates } from 'generaltranslation';
import {
  bloodError,
  literal,
  startsWith,
  tokenizeBlood,
  type Fail,
  type Token,
} from './tokens.js';
import {
  isChoiceCall,
  isTagHelper,
  taggedVariants,
  type Tagged,
} from './tagged.js';

type Site = {
  start: number;
  end: number;
  name?: string;
  variants: { source: string; tag?: Tagged }[];
  metadata: Updates[number]['metadata'];
};

function choiceCall(tokens: Token[], i: number) {
  return (
    startsWith(tokens, i, 't', '.') &&
    isChoiceCall(tokens[i + 2]?.text ?? '') &&
    tokens[i + 3]?.text === '('
  );
}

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
    (start: number): Fail =>
    (reason, fix, at) => {
      throw bloodError(file, source, at?.start ?? start, reason, fix);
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
        variants: [{ source: text }],
        metadata,
      });
      i += 5;
      if (tokens[i]?.text === ',') i++;
    }
  }

  // Track local bindings that shadow the t namespace.
  function walk(tokens: Token[], parentShadowed = false, inTag = false) {
    let shadowed = parentShadowed;
    let shadowBlock = false;
    let messageBody: Token | undefined;
    let shadowAt = -1;
    for (const [i, token] of tokens.entries()) {
      const { start } = token;
      if (i === shadowAt) shadowed = true;
      if (token.text === '=>') {
        // A pattern's bindings end at the next arm.
        const pattern = tokens[i - 1];
        shadowed =
          parentShadowed ||
          (pattern?.text === 't' && tokens[i - 2]?.text !== '.') ||
          !!pattern?.body?.some((part) => part.text === 't');
      }
      if (!shadowed && token.text === 't' && tokens[i - 1]?.text !== '.') {
        if (
          startsWith(tokens, i + 1, '.', 'text', '"') &&
          tokens[i + 2]!.end === tokens[i + 3]!.start
        )
          failAt(start)('Use t"…" instead of t.text"…"');
        if (!inTag && startsWith(tokens, i + 1, '.', 'COUNT'))
          failAt(start)(
            't.COUNT needs a surrounding plural, ordinal or fractional branch',
            'Write t.part"${t.COUNT} files" inside the branch'
          );
        const call = !inTag && choiceCall(tokens, i);
        if (
          !inTag &&
          !call &&
          tokens[i + 1]?.text === '.' &&
          isTagHelper(tokens[i + 2]?.text ?? '') &&
          ['{', '(', '"'].includes(tokens[i + 3]?.text ?? '')
        ) {
          if (tokens[i + 2]?.text === 'part')
            failAt(start)(
              'Use t.part"..." as a branch of t.plural, t.ordinal or t.fractional',
              'Use t"..." for a complete message'
            );
          failAt(start)(
            'Place t.' +
              tokens[i + 2]!.text +
              ' directly inside a translated string',
            'Keep the message structure in t"…" and pass variables as values'
          );
        }
        const quote = tokens[i + 1];
        if (
          call ||
          (quote?.parts && quote.text === '"' && token.end === quote.start)
        ) {
          messageBody = tokens[i + (call ? 3 : 1)]!;
          const tags = taggedVariants(
            call ? tokens.slice(i, i + 4) : messageBody,
            source,
            failAt(start)
          );
          sites.push({
            start,
            end: messageBody.end,
            variants: tags.map((tag) => ({ source: tag.source, tag })),
            metadata: {},
          });
        }
      }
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

      if (token.text === 'let' || token.text === 'const') {
        const j = i + (tokens[i + 1]?.text === 'mut' ? 2 : 1);
        if (tokens[j]?.text === 't') {
          if (tokens[i - 1]?.text === 'if' || tokens[i - 1]?.text === 'while')
            shadowBlock = true;
          else {
            // A direct message initializer still sees the outer t.
            const equals = startsWith(tokens, j + 1, ':', 'str')
              ? j + 3
              : j + 1;
            if (startsWith(tokens, equals, '=', 't', '"'))
              shadowAt = equals + 3;
            else if (startsWith(tokens, equals, '=', 't', '.'))
              shadowAt = equals + (choiceCall(tokens, equals + 1) ? 5 : 4);
            else shadowed = true;
          }
        }
      }
      if (startsWith(tokens, i, 'for', 't', 'in')) shadowBlock = true;
      if (token.text === 'fn') {
        let j = i + 1;
        while (
          j < tokens.length &&
          tokens[j]?.text !== '(' &&
          tokens[j]?.text !== '{'
        )
          j++;
        const parameters = tokens[j]?.body ?? [];
        shadowBlock = parameters.some((_, k) =>
          startsWith(parameters, k, 't', ':')
        );
      }
      if (token.body) {
        if (
          token.text === '{' &&
          (startsWith(tokens, i - 2, 'test', '"') ||
            startsWith(tokens, i - 3, 'test', '"', '('))
        )
          continue;
        const block =
          token.text === '{' &&
          tokens[i - 1]?.text !== 'needs' &&
          tokens[i - 1]?.text !== 'fails';
        walk(
          token.body,
          shadowed || (block && shadowBlock),
          inTag || token === messageBody
        );
        if (block) shadowBlock = false;
      }
      if (!token.parts || token.parts.length === 1) continue;
      for (const part of token.parts) {
        if (typeof part !== 'string')
          walk(part, shadowed, inTag || token === messageBody);
      }
    }
  }
  walk(tokenizeBlood(file, source));
  return sites;
}

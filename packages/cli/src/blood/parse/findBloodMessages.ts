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

function isVisibility(token: Token | undefined): boolean {
  return token?.text === 'pub' || token?.text === 'priv';
}

function bindsT(pattern: Token | undefined): boolean {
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

function armBindsT(tokens: Token[], arrow: number) {
  // A guard follows the pattern, while a closure parameter can have a type.
  let end = arrow;
  for (let i = arrow - 1; i >= 0; i--) {
    const word = tokens[i]!.text;
    if (word === '=>' || word === ',') break;
    if (word === 'if') end = i;
    if (word === ':' && tokens[i - 1]?.text === 't') return true;
  }
  return tokens[end - 2]?.text !== '.' && bindsT(tokens[end - 1]);
}

function afterInitializer(tokens: Token[], start: number, source: string) {
  // Parenthesized expressions, calls, match arms and if bodies are already grouped.
  for (let i = start; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.text === ';') return i;
    const prev = tokens[i - 1];
    if (
      prev &&
      i > start &&
      token.text !== 'else' &&
      prev.text !== 'else' &&
      token.text !== '.' &&
      prev.text !== '.' &&
      token.text !== '{' &&
      source.slice(prev.end, token.start).includes('\n')
    )
      return i;
  }
  return tokens.length;
}

function attributes(tokens: Token[], fail: Fail): Site['metadata'] {
  const metadata: Site['metadata'] = {};
  const seen = new Set<string>();
  for (let i = 0; i < tokens.length;) {
    const key = tokens[i]!.text;
    const value = tokens[i + 2];
    if (tokens[i + 1]?.text !== ':' || !value || seen.has(key))
      return fail(
        'Invalid or duplicate @gt.Messages option',
        'Supply each option once',
        tokens[i]
      );
    seen.add(key);
    const next = tokens[i + 3];
    const extra =
      next && next.text !== ',' && tokens[i + 4]?.text !== ':'
        ? next
        : undefined;
    if (key === 'context' || key === 'id') {
      const text = literal(value, extra);
      if (!text)
        return fail(
          `@gt.Messages ${key} needs a nonempty literal string`,
          key === 'context'
            ? 'Write the context directly, for example context: "Toolbar button"'
            : 'Use a fixed ID such as id: "toolbar.save"',
          value
        );
      metadata[key] = text;
    } else if (key === 'requires_review') {
      if (extra || !['true', 'false'].includes(value.text))
        return fail(
          'requires_review must be a boolean literal',
          'Use true or false',
          value
        );
      metadata.requiresReview = value.text === 'true';
    } else if (key === 'max_chars') {
      const max = Number(value.text.replaceAll('_', ''));
      if (
        extra ||
        !/^\d[\d_]*$/.test(value.text) ||
        !Number.isSafeInteger(max) ||
        max < 1
      )
        return fail(
          'max_chars must be a positive integer literal',
          'Use a length such as max_chars: 40',
          value
        );
      metadata.maxChars = max;
    } else
      return fail(
        `Unknown @gt.Messages option "${key}"`,
        'Use context, id, max_chars or requires_review',
        tokens[i]
      );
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
    const ids = new Set<string>();
    for (let i = 0; i < tokens.length;) {
      // The loop starts at the first annotation or token of a field.
      const start = tokens[i]!.start;
      const fail = failAt(start);
      let metadata: Site['metadata'] = {};
      if (startsWith(tokens, i, '@', 'gt', '.', 'Messages', '(')) {
        metadata = attributes(tokens[i + 4]?.body ?? [], fail);
        i += 5;
      }
      if (isVisibility(tokens[i])) i++;
      const name = tokens[i]?.text;
      const value = tokens[i + 4];
      const next = tokens[i + 5];
      const extra =
        next &&
        next.text !== ',' &&
        next.text !== '@' &&
        !isVisibility(next) &&
        tokens[i + 6]?.text !== ':'
          ? next
          : undefined;
      const text = literal(value, extra);
      if (
        !name ||
        !startsWith(tokens, i + 1, ':', 'str', '=') ||
        !value ||
        text === undefined
      )
        return fail(
          'Each @derive(gt.Messages) field must be a str with a literal default',
          'Use a fixed ICU string such as "Hello, {name}!" and pass values when calling the generated function',
          value ?? tokens[i]
        );
      const id = metadata.id ?? name;
      if (ids.has(id))
        return fail(
          `Duplicate Blood message ID "${id}"`,
          'Use a unique id for each field. A field without an id uses its name'
        );
      ids.add(id);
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
    let condition = false;
    let patternScope = false;
    let patternEnds = -1;
    let messageBody: Token | undefined;
    let shadowAt = -1;
    for (const [i, token] of tokens.entries()) {
      const { start } = token;
      if (i === shadowAt) shadowed = true;
      if (i === patternEnds) patternScope = true;
      if (token.text === 'if' || token.text === 'while') condition = true;
      if (condition && token.text === 'is') {
        const index = i + (tokens[i + 1]?.text === '.' ? 3 : 1);
        const pattern = tokens[index];
        // A unit variant is followed immediately by the body of the if.
        const body =
          pattern?.text === '{' &&
          !['{', '&', '|'].includes(tokens[index + 1]?.text ?? '');
        if (!body && bindsT(pattern)) patternEnds = index + 1;
      }
      if (token.text === '=>') {
        condition = false;
        patternScope = false;
        // A pattern's bindings end at the next arm.
        shadowed = parentShadowed || armBindsT(tokens, i);
      }
      if (
        !shadowed &&
        !patternScope &&
        token.text === 't' &&
        tokens[i - 1]?.text !== '.'
      ) {
        if (!inTag && startsWith(tokens, i + 1, '.', 'COUNT'))
          failAt(start)(
            't.COUNT needs a surrounding plural, ordinal or fractional branch',
            'Write t.part"${t.COUNT} files" inside the branch'
          );
        const helper =
          tokens[i + 1]?.text === '.' ? tokens[i + 2]?.text : undefined;
        const call = !inTag && helper && isChoiceCall(helper);
        const arg = tokens[i + 3];
        if (
          helper &&
          helper !== 'part' &&
          arg?.text === '"' &&
          tokens[i + 2]!.end === arg.start
        )
          failAt(start)(
            `Unsupported string tag t.${helper}`,
            'Use t"…" for a complete message or t.part"…" inside a branch'
          );
        if (call && arg?.text !== '(')
          failAt(start)(
            `Call t.${helper} directly so GT can extract its branches`,
            `Write t.${helper}(count, other: "Items") and let Blood infer the types`
          );
        if (
          arg?.text === '{' &&
          (helper === 'Derived' || helper?.startsWith('Format_'))
        ) {
          const method =
            helper === 'Derived' ? 'derive' : helper.slice('Format_'.length);
          failAt(start)(
            `GT cannot extract a manually constructed t.${helper} record`,
            `Use t.${method} directly inside an interpolation with literal options or alternatives`
          );
        }
        if (inTag && helper && arg?.text === '{' && !isTagHelper(helper))
          failAt(start)(
            `Unsupported choice record t.${helper}`,
            'Use t.Plural, t.Ordinal or t.Fractional inside a translated sentence'
          );
        if (!inTag && helper && isTagHelper(helper)) {
          if (helper === 'part')
            failAt(start)(
              'Use t.part"..." as a branch of t.plural, t.ordinal or t.fractional',
              'Use t"..." for a complete message'
            );
          failAt(start)(
            `Place t.${helper} directly inside a translated string`,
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
          if (isVisibility(tokens[j])) j++;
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
        const pattern = tokens[j]?.text === '.' ? j + 2 : j;
        if (bindsT(tokens[pattern])) {
          if (tokens[i - 1]?.text === 'if' || tokens[i - 1]?.text === 'while')
            shadowBlock = true;
          else {
            let equals = pattern + 1;
            if (tokens[equals]?.text === ':') {
              while (equals < tokens.length && tokens[equals]?.text !== '=')
                equals++;
            }
            shadowAt = afterInitializer(tokens, equals + 1, source);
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
          shadowed || patternScope || (block && shadowBlock),
          inTag || token === messageBody
        );
        if (block) {
          shadowBlock = false;
          condition = false;
          patternScope = false;
        }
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

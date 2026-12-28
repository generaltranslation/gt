import type { Updates } from 'generaltranslation';
import {
  bloodError,
  hasOneArgument,
  literal,
  startsWith,
  tokenizeBlood,
  type Token,
} from './tokens.js';
import { taggedVariants } from './tagged.js';
import { messageVariants } from './derive.js';
import { inlineMethod, type InlineMethod } from './inlineMethod.js';

type Site = Partial<InlineMethod> & {
  start: number;
  end: number;
  texts: string[];
  rich: boolean;
  deferred?: boolean;
  links?: boolean;
  tags?: ReturnType<typeof taggedVariants>;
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

  function method(
    tokens: Token[],
    index: number,
    start: number,
    bound: boolean
  ) {
    const helper = tokens[index]?.text;
    const call = tokens[index + 1];
    if (!helper || call?.text !== '(' || !call.body) return;
    const fail = failAt(start);
    const args = call.body;
    const rich = helper === (bound ? 'rich' : 'T');
    const deferred = helper === 'msg';
    const select = bound && helper === 'select';
    if (!rich && !deferred && !select && helper !== (bound ? 'text' : 't')) {
      if (bound) {
        const links = helper.endsWith('_links');
        const inline = inlineMethod(
          links ? helper.slice(0, -6) : helper,
          args,
          fail
        );
        if (inline)
          sites.push({
            start,
            end: call.end,
            rich,
            links,
            metadata: {},
            ...inline,
          });
      }
      return;
    }
    const locale = !bound && !deferred;
    const comma = locale ? args.findIndex((arg) => arg.text === ',') : -1;
    if (locale && comma < 1)
      fail(`messages.${helper} needs a locale and a message`);
    const expression = args.slice(
      comma + 1,
      args.at(-1)?.text === ',' ? -1 : undefined
    );
    const text =
      !select && expression.length === 1 ? literal(expression[0]) : undefined;
    sites.push({
      start,
      end: call.end,
      texts:
        text === undefined
          ? messageVariants(expression, source, fail, select)
          : [text],
      rich,
      ...(deferred && { deferred: true }),
      metadata: {},
    });
  }

  // Only track translator names and local bindings that hide the messages namespace.
  function declare(
    scope: Map<string, boolean>,
    name: string,
    receiver: boolean
  ) {
    if (receiver || name === 'messages' || name === 't')
      scope.set(name, receiver);
    else scope.delete(name);
  }

  const quotes = new WeakSet<Token>();
  function walk(
    tokens: Token[],
    parent?: ReadonlyMap<string, boolean>,
    inTag = false
  ) {
    let scope = new Map(parent);
    let blockScope: Map<string, boolean> | undefined;
    let pending: { at: number; name: string; receiver: boolean } | undefined;
    for (const [i, token] of tokens.entries()) {
      const { start } = token;
      if (pending?.at === i) {
        declare(scope, pending.name, pending.receiver);
        pending = undefined;
      }
      // Each match arm gets its own bindings, including enum payloads.
      if (token.text === '=>' && parent?.size) {
        scope = new Map(parent);
        const pattern = tokens[i - 1];
        if (pattern?.body) {
          for (const part of pattern.body) {
            if (scope.has(part.text) || part.text === 'messages')
              declare(scope, part.text, false);
          }
        } else if (pattern && tokens[i - 2]?.text !== '.') {
          declare(scope, pattern.text, false);
        }
      }
      if (
        token.text === 't' &&
        tokens[i - 1]?.text !== '.' &&
        !scope.has('t')
      ) {
        if (
          !inTag &&
          tokens[i + 1]?.text === '.' &&
          /^(?:(?:Plural|Ordinal|Fractional)(?:Parts)?|num|currency|unit|date|time|part|derive)$/.test(
            tokens[i + 2]?.text ?? ''
          ) &&
          ['{', '(', '"'].includes(tokens[i + 3]?.text ?? '')
        ) {
          failAt(start)(
            'Place t.' +
              tokens[i + 2]!.text +
              ' directly inside a translated string',
            'Keep the message structure in t"…" and pass variables as values'
          );
        }
        const last = startsWith(tokens, i + 1, '.', 'text') ? i + 3 : i + 1;
        const quote = tokens[last];
        if (
          quote?.parts &&
          quote.text === '"' &&
          tokens[last - 1]?.end === quote.start
        ) {
          quotes.add(quote);
          const tags = taggedVariants(quote, source, failAt(start));
          sites.push({
            start,
            end: quote.end,
            texts: tags.map((tag) => tag.source),
            tags,
            rich: false,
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
        const name = tokens[j]?.text;
        if (name) {
          const receiver =
            startsWith(tokens, j + 1, ':', 'messages', '.', 'Translator') ||
            (!scope.has('messages') &&
              startsWith(tokens, j + 1, '=', 'messages', '.', 'bind', '(') &&
              tokens[j + 6]?.text !== '.');
          if (tokens[i - 1]?.text === 'if' || tokens[i - 1]?.text === 'while') {
            blockScope = new Map(scope);
            declare(blockScope, name, receiver);
          } else if (startsWith(tokens, j + 1, '=', name, '.')) {
            // In "let t = t.text(...)" the initializer still sees the outer t.
            pending = { at: j + 5, name, receiver };
          } else declare(scope, name, receiver);
        }
      }
      if (token.text === 'for' && tokens[i + 2]?.text === 'in') {
        blockScope = new Map(scope);
        declare(blockScope, tokens[i + 1]!.text, false);
      }
      if (token.text === 'fn') {
        let j = i + 1;
        while (
          j < tokens.length &&
          tokens[j]?.text !== '(' &&
          tokens[j]?.text !== '{'
        )
          j++;
        const parameters = tokens[j]?.body ?? [];
        blockScope = new Map(scope);
        for (const [k, param] of parameters.entries()) {
          if (parameters[k + 1]?.text !== ':') continue;
          declare(
            blockScope,
            param.text,
            startsWith(parameters, k + 2, 'messages', '.', 'Translator')
          );
        }
      }
      if (
        tokens[i + 1]?.text === '.' &&
        tokens[i - 1]?.text !== '.' &&
        tokens[i - 1]?.text !== 'fn'
      ) {
        if (token.text === 'messages' && !scope.has('messages')) {
          if (
            startsWith(tokens, i + 2, 'bind', '(') &&
            !hasOneArgument(tokens[i + 3]?.body ?? [])
          )
            failAt(start)('messages.bind needs one locale');
          if (startsWith(tokens, i + 2, 'bind', '(', '.'))
            method(tokens, i + 5, start, true);
          else method(tokens, i + 2, start, false);
        } else if (scope.get(token.text)) method(tokens, i + 2, start, true);
      }
      if (token.body) {
        if (
          token.text === '{' &&
          (startsWith(tokens, i - 2, 'test', '"') ||
            startsWith(tokens, i - 3, 'test', '"', '('))
        )
          continue;
        if (
          blockScope &&
          token.text === '{' &&
          tokens[i - 1]?.text !== 'needs'
        ) {
          walk(token.body, blockScope, inTag);
          blockScope = undefined;
        } else walk(token.body, scope, inTag);
      }
      if (!token.parts || token.parts.length === 1) continue;
      for (const part of token.parts) {
        if (typeof part !== 'string')
          walk(part, scope, inTag || quotes.has(token));
      }
    }
  }
  walk(tokenizeBlood(file, source));
  return sites;
}

import { MAX_MESSAGE_VARIANTS } from 'generaltranslation/internal';
import { literal, startsWith, type Fail, type Token } from './tokens.js';

export function messageVariants(
  tokens: Token[],
  source: string,
  fail: Fail
): string[] {
  function dynamic(at = tokens[0]): never {
    return fail(
      'A Blood message contains a dynamic expression',
      'Use t.derive with literal if or match branches, or interpolate a value directly',
      at
    );
  }

  function checkSize(size: number) {
    if (size > MAX_MESSAGE_VARIANTS) {
      fail(
        `A Blood message has more than ${MAX_MESSAGE_VARIANTS} possible texts`,
        'Split it into smaller messages',
        tokens[0]
      );
    }
  }

  function unique(values: string[]) {
    const result = [...new Set(values)];
    checkSize(result.length);
    return result;
  }

  function branches(expression: Token[]): string[] {
    const { values, end } = branch(expression, 0);
    return end === expression.length ? values : dynamic(expression[end]);
  }

  function branch(
    expression: Token[],
    start: number
  ): { values: string[]; end: number } {
    const first = expression[start];
    const text = literal(first);
    if (text !== undefined) return { values: [text], end: start + 1 };
    if (first?.body && (first.text === '{' || first.text === '('))
      return { values: branches(first.body), end: start + 1 };
    if (first?.text === 'if') {
      let index = start + 2;
      while (index < expression.length && expression[index]?.text !== 'else')
        index++;
      const yes = expression[index - 1];
      const no = expression[index + 1]?.text;
      if (
        index < start + 3 ||
        yes?.text !== '{' ||
        !yes.body ||
        (no !== '{' && no !== 'if')
      )
        return dynamic(first);
      const other = branch(expression, index + 1);
      return {
        values: unique([...branches(yes.body), ...other.values]),
        end: other.end,
      };
    }
    if (first?.text === 'match') {
      let index = start + 2;
      while (index < expression.length && expression[index]?.text !== '{')
        index++;
      const body = expression[index]?.body;
      if (!body?.length) return dynamic(first);
      const values: string[] = [];
      for (let i = 0; i < body.length;) {
        const pattern = i;
        while (i < body.length && body[i]?.text !== '=>') {
          if (body[i]?.text === ',') return dynamic(body[i]);
          i++;
        }
        if (i === pattern || i >= body.length) return dynamic(body[pattern]);
        const arm = branch(body, i + 1);
        values.push(...arm.values);
        i = arm.end;
        // Blood allows either commas or line breaks between match arms.
        const next = body[i];
        if (next?.text === ',') i++;
        else if (
          next &&
          !source.slice(body[i - 1]?.end, next.start).includes('\n')
        )
          return dynamic(next);
      }
      return { values: unique(values), end: index + 1 };
    }
    return dynamic(first);
  }

  // The Blood compiler checks exhaustiveness on the original match.
  if (tokens.length !== 4 || !startsWith(tokens, 0, 't', '.', 'derive', '('))
    return dynamic();
  const args = tokens[3]?.body ?? [];
  return branches(args.at(-1)?.text === ',' ? args.slice(0, -1) : args);
}

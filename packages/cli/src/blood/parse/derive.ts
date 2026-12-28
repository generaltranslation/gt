import { MAX_MESSAGE_VARIANTS } from 'generaltranslation/internal';
import { startsWith, type Token } from './tokens.js';

type Fail = (message: string, fix?: string) => never;

export function messageVariants(
  tokens: Token[],
  source: string,
  fail: Fail,
  select = false,
  namespace: 'gt' | 't' = 'gt'
): string[] {
  function dynamic(): never {
    return fail(
      'A Blood message contains a dynamic expression',
      `Use a literal, ${namespace}.derive with literal if or match branches, or an @derive(gt.Messages) field for variables`
    );
  }

  function checkSize(size: number) {
    if (size > MAX_MESSAGE_VARIANTS) {
      fail(
        `A Blood message has more than ${MAX_MESSAGE_VARIANTS} possible texts`,
        'Split it into smaller messages'
      );
    }
  }

  function unique(values: string[]) {
    const result = [...new Set(values)];
    checkSize(result.length);
    return result;
  }

  function expand(parts: (string | Token[])[]) {
    let texts = [''];
    for (const part of parts) {
      const values = typeof part === 'string' ? [part] : derived(part);
      checkSize(texts.length * values.length);
      texts = unique(
        texts.flatMap((prefix) => values.map((value) => prefix + value))
      );
    }
    return texts;
  }

  function derived(expression: Token[], receiver = 'gt'): string[] {
    if (
      expression.length !== 4 ||
      !startsWith(expression, 0, receiver, '.', 'derive', '(')
    )
      return dynamic();
    const args = expression[3]?.body ?? [];
    return branches(args.at(-1)?.text === ',' ? args.slice(0, -1) : args);
  }

  function branches(expression: Token[]): string[] {
    const { values, end } = branch(expression, 0);
    return end === expression.length ? values : dynamic();
  }

  function branch(
    expression: Token[],
    start: number
  ): { values: string[]; end: number } {
    const first = expression[start];
    if (first?.parts) return { values: expand(first.parts), end: start + 1 };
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
        return dynamic();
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
      if (!body?.length) return dynamic();
      const values: string[] = [];
      for (let i = 0; i < body.length;) {
        const pattern = i;
        while (i < body.length && body[i]?.text !== '=>') {
          if (body[i]?.text === ',') return dynamic();
          i++;
        }
        if (i === pattern || i >= body.length) return dynamic();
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
          return dynamic();
      }
      return { values: unique(values), end: index + 1 };
    }
    return dynamic();
  }

  // The Blood compiler checks exhaustiveness on the original match.
  if (select) return tokens[0]?.text === 'match' ? branches(tokens) : dynamic();
  const parts = tokens[0]?.parts;
  return tokens.length === 1 && parts
    ? expand(parts)
    : derived(tokens, namespace);
}

import * as parser from '@babel/parser';
import generate from '@babel/generator';
import * as t from '@babel/types';
import { describe, expect, it } from 'vitest';
import { lowerJsx } from '../lowerJsx';
import { writeBack } from '../writeBack';

describe('writeBack()', () => {
  it('throws for a wrapper around something the file does not hold', () => {
    const code = 'export const App = () => <div>Hello {name}</div>;';
    const source = parser.parse(code, {
      sourceType: 'module',
      plugins: ['jsx'],
    });
    const lowered = lowerJsx(source);
    const stray = t.identifier('name');

    expect(() =>
      writeBack(source, lowered, [
        {
          around: 'value',
          of: stray,
          wrapper: t.callExpression(t.identifier('jsx'), [stray]),
        },
      ])
    ).toThrow('A JSX insertion has no place in the source');
    // Nothing was wrapped on the way to the failure
    expect(generate(source).code).toBe(code);
  });
});

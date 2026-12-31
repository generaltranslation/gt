import * as parser from '@babel/parser';
import generate from '@babel/generator';
import * as t from '@babel/types';
import { NodePath } from '@babel/traverse';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { lowerJsx } from '../lowerJsx';
import { writeBack } from '../writeBack';

it('visits a linear number of paths when lowering nested JSX', () => {
  const visit = vi.spyOn(NodePath.prototype, 'visit');
  onTestFinished(() => visit.mockRestore());

  function visits(depth: number) {
    const source = parser.parse(
      '<div>{'.repeat(depth) +
        'value' +
        ' as React.ReactNode}</div>'.repeat(depth),
      { plugins: ['jsx', 'typescript'] }
    );
    visit.mockClear();
    const lowered = lowerJsx(source);
    expect(lowered.elements.size).toBe(depth);
    return visit.mock.calls.length;
  }

  const shallow = visits(20);
  expect(visits(40)).toBeLessThan(3 * shallow);
});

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

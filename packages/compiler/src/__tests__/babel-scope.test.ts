import { transformSync } from '@babel/core';
import type { NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { describe, expect, it, vi } from 'vitest';
import { precomputeMessages } from '../babel';

// Babel and the plugin can resolve the same traverse instance in an application.
vi.mock('@babel/traverse', async () => {
  const { createRequire } = await import('node:module');
  const localRequire = createRequire(import.meta.url);
  return createRequire(localRequire.resolve('@babel/core'))('@babel/traverse');
});

describe('precomputeMessages with a shared Babel traversal', () => {
  it('preserves binding removal for the next plugin on a non-GT file', () => {
    const replaceValue = () => ({
      visitor: {
        Program(program: NodePath<t.Program>) {
          program.scope.getBinding('value')!.path.remove();
          expect(program.scope.hasOwnBinding('value')).toBe(false);
          program.scope.push({
            id: t.identifier('value'),
            init: t.numericLiteral(2),
            kind: 'const',
          });
        },
      },
    });
    const result = transformSync(
      'const value = 1, other = 0; console.log(value);',
      {
        babelrc: false,
        configFile: false,
        plugins: [precomputeMessages, replaceValue],
      }
    );
    expect(result?.code).toContain('const value = 2');
  });

  it.each([
    'const T = require("gt-react").T;',
    'const {T} = require("gt-react");',
    String.raw`import {msg} from 'gt-react'; const T = requ\u0069re('gt-react').T;`,
  ])('still hashes a CommonJS root: %s', (declaration) => {
    const result = transformSync(declaration + 'const page = <T>Book</T>;', {
      babelrc: false,
      configFile: false,
      filename: 'App.jsx',
      parserOpts: { plugins: ['jsx'] },
      plugins: [precomputeMessages],
    });
    expect(result?.code).toContain('_hash="0706372c13931291"');
  });
});

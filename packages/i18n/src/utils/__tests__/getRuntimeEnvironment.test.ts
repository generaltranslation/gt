import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRuntimeEnvironment } from '../getRuntimeEnvironment';

/**
 * Runs the function as a browser runs it from a bundle: the bundler has
 * replaced `process.env.NODE_ENV` with `mode`, as @rollup/plugin-replace does
 * by text, and there is no `process` and no `import.meta.env`.
 */
function runBundledFor(mode: string): unknown {
  const source = readFileSync(
    new URL('../getRuntimeEnvironment.ts', import.meta.url),
    'utf8'
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  const bundled = outputText
    .replaceAll('process.env.NODE_ENV', JSON.stringify(mode))
    .replaceAll('import.meta', '({})');
  const exports: { getRuntimeEnvironment?: () => unknown } = {};
  runInNewContext(bundled, { exports });
  return exports.getRuntimeEnvironment?.();
}

describe('getRuntimeEnvironment()', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['development', 'development'],
    ['production', 'production'],
    ['test', 'production'],
  ])('reads NODE_ENV=%s as %s where there is a process', (mode, expected) => {
    vi.stubEnv('NODE_ENV', mode);

    expect(getRuntimeEnvironment()).toBe(expected);
  });

  it.each([
    ['development', 'development'],
    ['production', 'production'],
  ])(
    'reads the %s mode a bundler wrote in, in a browser that has no process',
    (mode, expected) => {
      expect(runBundledFor(mode)).toBe(expected);
    }
  );
});

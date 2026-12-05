import { expect, it } from 'vitest';
import { parseBuildPhases } from '../runner/build.mjs';

it('reads the compile time from a build with warnings', () => {
  expect(parseBuildPhases('⚠ Compiled with warnings in 6.3s')).toEqual({
    compileMs: 6300,
  });
});

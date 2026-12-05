import { expect, it } from 'vitest';
import { parseBuildPhases } from '../runner/build.mjs';

it('reads phase times from next build output', () => {
  const output = [
    '⚠ Compiled with warnings in 6.3s',
    '  Finished TypeScript in 1786ms ...',
    '  Collecting page data using 15 workers ...',
    '  Generating static pages using 15 workers (0/6602) ...',
    '✓ Generating static pages using 15 workers (6602/6602) in 2.4min',
    '  Finalizing page optimization ...',
  ].join('\n');
  expect(parseBuildPhases(output)).toEqual({
    compileMs: 6300,
    typescriptMs: 1786,
    staticPagesMs: 144000,
  });
  expect(parseBuildPhases('✓ Compiled successfully in 1682ms')).toEqual({
    compileMs: 1682,
  });
});

import { expect, it, vi } from 'vitest';
import { transformWithPlugin } from './transformWithPlugin';

// The plugin with a write-back that fails, as it does for a wrapper it cannot place.
vi.mock('../transform/jsx-source/writeBack', () => ({
  writeBack() {
    throw new Error('A JSX insertion has no place in the source');
  },
}));

it('leaves a file as it was and reports it when writing back fails', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});

  const output = await transformWithPlugin(
    undefined,
    `import { T } from 'gt-react';\nexport const App = () => <T>Hello world</T>;`
  );
  const reported = error.mock.calls.flat().join('\n');
  error.mockRestore();

  expect(output).toBeNull();
  expect(reported).toContain('Error processing');
  expect(reported).toContain('A JSX insertion has no place in the source');
});

import { execSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { getPackageInfo } from '../packageInfo.js';

vi.mock('node:child_process', () => ({ execSync: vi.fn() }));

describe('getPackageInfo', () => {
  it('selects the exact global package name and preserves its version', async () => {
    vi.mocked(execSync).mockReturnValueOnce(
      JSON.stringify({
        dependencies: {
          '@example/gtxcli': { version: '1.0.0' },
          '@example/gt.cli': { version: '2.0.0-rc.1+build' },
        },
      })
    );
    await expect(getPackageInfo('@example/gt.cli')).resolves.toEqual({
      version: '2.0.0-rc.1+build',
    });
  });

  it('keeps the lookup key out of the npm command', async () => {
    vi.mocked(execSync).mockReturnValueOnce('{"dependencies":{}}');
    await expect(getPackageInfo('--help')).resolves.toBeUndefined();
    expect(execSync).toHaveBeenLastCalledWith(
      'npm list --global --depth=0 --json',
      expect.any(Object)
    );
  });

  it('returns undefined if npm fails', async () => {
    vi.mocked(execSync).mockImplementationOnce(() => {
      throw new Error('npm unavailable');
    });
    await expect(getPackageInfo('gt')).resolves.toBeUndefined();
  });
});

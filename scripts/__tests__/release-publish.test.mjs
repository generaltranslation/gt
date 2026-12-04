import { describe, expect, test, vi } from 'vitest';
import {
  extractPublishedTags,
  isRetryablePublishFailure,
  isVersionInNpmInfo,
  publishWithRetries,
  waitForPackagesOnNpm,
} from '../release-publish.mjs';

describe('extractPublishedTags', () => {
  test('parses scoped and unscoped tags from changeset publish stdout', () => {
    const stdout = [
      '🦋  Creating git tags...',
      '🦋  New tag:  @generaltranslation/api@0.6.1',
      '🦋  New tag:  gt@2.28.7',
      '🦋  New tag:  gt@2.28.7',
      '🦋  New tag:  v1.0.0',
    ].join('\n');

    expect(extractPublishedTags(stdout)).toEqual([
      {
        tag: '@generaltranslation/api@0.6.1',
        name: '@generaltranslation/api',
        version: '0.6.1',
      },
      {
        tag: 'gt@2.28.7',
        name: 'gt',
        version: '2.28.7',
      },
    ]);
  });
});

describe('isRetryablePublishFailure', () => {
  test('matches Rekor transparency log conflict errors', () => {
    expect(
      isRetryablePublishFailure(
        '🦋  \u001b[31merror\u001b[39m npm error code TLOG_CREATE_ENTRY_ERROR'
      )
    ).toBe(true);
    expect(isRetryablePublishFailure('npm error code E403')).toBe(false);
  });
});

describe('isVersionInNpmInfo', () => {
  test('checks versions array and single-version fallback', () => {
    expect(
      isVersionInNpmInfo(
        JSON.stringify({ versions: ['1.0.0', '1.0.1'] }),
        '1.0.1'
      )
    ).toBe(true);
    expect(
      isVersionInNpmInfo(JSON.stringify({ versions: ['1.0.0'] }), '1.0.1')
    ).toBe(false);
    expect(
      isVersionInNpmInfo(JSON.stringify({ version: '1.0.1' }), '1.0.1')
    ).toBe(true);
    expect(isVersionInNpmInfo('not-json', '1.0.1')).toBe(false);
  });
});

describe('waitForPackagesOnNpm', () => {
  test('polls until all packages appear in npm info', async () => {
    let calls = 0;
    const sleep = vi.fn(async () => {});
    const pending = await waitForPackagesOnNpm(
      [{ tag: 'gt@2.28.7', name: 'gt', version: '2.28.7' }],
      {
        checkPackage: async () => {
          calls++;
          return calls >= 2;
        },
        sleep,
        pollIntervalMs: 100,
        timeoutMs: 1000,
      }
    );

    expect(pending).toEqual([]);
    expect(calls).toBe(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  test('returns remaining packages when timeout is reached', async () => {
    let currentTime = 0;
    const sleep = vi.fn(async (ms) => {
      currentTime += ms;
    });
    const pkg = { tag: 'gt@2.28.7', name: 'gt', version: '2.28.7' };

    const pending = await waitForPackagesOnNpm([pkg], {
      checkPackage: async () => false,
      sleep,
      pollIntervalMs: 100,
      timeoutMs: 250,
      now: () => currentTime,
    });

    expect(pending).toEqual([pkg]);
  });
});

describe('publishWithRetries', () => {
  test('returns immediately when attempt 1 succeeds', async () => {
    const runPublish = vi.fn(async () => ({
      code: 0,
      stdout: '🦋  New tag:  gt@2.28.7\n',
      stderr: '',
    }));

    const code = await publishWithRetries({
      runPublish,
      retryDelayMs: 0,
      log: () => {},
    });

    expect(code).toBe(0);
    expect(runPublish).toHaveBeenCalledTimes(1);
  });

  test('does not retry non-Rekor publish failures', async () => {
    const runPublish = vi.fn(async () => ({
      code: 1,
      stdout: '',
      stderr: 'npm error code E403',
    }));

    const code = await publishWithRetries({
      runPublish,
      retryDelayMs: 0,
      log: () => {},
    });

    expect(code).toBe(1);
    expect(runPublish).toHaveBeenCalledTimes(1);
  });

  test('retries after TLOG_CREATE_ENTRY_ERROR and waits for published packages on npm', async () => {
    const runPublish = vi
      .fn()
      .mockResolvedValueOnce({
        code: 1,
        stdout: [
          '🦋  New tag:  gt@2.28.7',
          '🦋  error npm error code TLOG_CREATE_ENTRY_ERROR',
        ].join('\n'),
        stderr: '',
      })
      .mockResolvedValueOnce({
        code: 0,
        stdout: '🦋  New tag:  gt-next@11.4.25\n',
        stderr: '',
      });
    const checkPackage = vi.fn(async () => true);
    const sleep = vi.fn(async () => {});
    const log = vi.fn();

    const code = await publishWithRetries({
      args: ['--tag', 'latest'],
      maxAttempts: 3,
      retryDelayMs: 500,
      runPublish,
      checkPackage,
      sleep,
      log,
    });

    expect(code).toBe(0);
    expect(runPublish).toHaveBeenCalledTimes(2);
    expect(runPublish).toHaveBeenNthCalledWith(1, ['--tag', 'latest']);
    expect(runPublish).toHaveBeenNthCalledWith(2, ['--tag', 'latest']);
    expect(checkPackage).toHaveBeenCalledWith({
      tag: 'gt@2.28.7',
      name: 'gt',
      version: '2.28.7',
    });
    expect(sleep).toHaveBeenCalledWith(500);
  });

  test('stops after maxAttempts when TLOG_CREATE_ENTRY_ERROR persists', async () => {
    const runPublish = vi.fn(async () => ({
      code: 1,
      stdout: 'npm error code TLOG_CREATE_ENTRY_ERROR',
      stderr: '',
    }));

    const code = await publishWithRetries({
      maxAttempts: 3,
      retryDelayMs: 0,
      runPublish,
      sleep: async () => {},
      log: () => {},
    });

    expect(code).toBe(1);
    expect(runPublish).toHaveBeenCalledTimes(3);
  });
});

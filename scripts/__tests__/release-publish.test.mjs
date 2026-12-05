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

const REKOR_409_LINE = (pkg) =>
  `🦋  \u001b[31merror\u001b[39m an error occurred while publishing ${pkg}: TLOG_CREATE_ENTRY_ERROR error creating tlog entry - (409) an equivalent entry already exists in the transparency log with UUID 108e9186`;

describe('isRetryablePublishFailure', () => {
  test('returns true when every failed package hit the Rekor 409 conflict', () => {
    const output = [
      REKOR_409_LINE('gt-node'),
      REKOR_409_LINE('@generaltranslation/format'),
      '🦋  error packages failed to publish:',
      '🦋  gt-node@1.0.47',
      '🦋  @generaltranslation/format@0.1.12',
    ].join('\n');

    expect(isRetryablePublishFailure(output)).toBe(true);
  });

  test('returns false for mixed failures, non-409 tlog errors, or unlisted package errors', () => {
    expect(isRetryablePublishFailure('npm error code E403')).toBe(false);

    expect(
      isRetryablePublishFailure(
        '🦋  error an error occurred while publishing gt-node: TLOG_CREATE_ENTRY_ERROR error creating tlog entry - (500) internal error'
      )
    ).toBe(false);

    const mixedOutput = [
      REKOR_409_LINE('gt-node'),
      '🦋  error an error occurred while publishing gt-react: E403 403 Forbidden',
      '🦋  error packages failed to publish:',
      '🦋  gt-node@1.0.47',
      '🦋  gt-react@11.4.25',
    ].join('\n');
    expect(isRetryablePublishFailure(mixedOutput)).toBe(false);

    const missingErrorDetail = [
      REKOR_409_LINE('gt-node'),
      '🦋  error packages failed to publish:',
      '🦋  gt-node@1.0.47',
      '🦋  gt-react@11.4.25',
    ].join('\n');
    expect(isRetryablePublishFailure(missingErrorDetail)).toBe(false);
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
          REKOR_409_LINE('gt-next'),
          '🦋  error packages failed to publish:',
          '🦋  gt-next@11.4.25',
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

  test('aborts retry and honors visibilityTimeoutMs when published tags never appear in npm info', async () => {
    let currentTime = 0;
    const sleep = vi.fn(async (ms) => {
      currentTime += ms;
    });
    const runPublish = vi.fn(async () => ({
      code: 1,
      stdout: [
        '🦋  New tag:  gt@2.28.7',
        REKOR_409_LINE('gt-next'),
        '🦋  error packages failed to publish:',
        '🦋  gt-next@11.4.25',
      ].join('\n'),
      stderr: '',
    }));
    const log = vi.fn();

    const code = await publishWithRetries({
      maxAttempts: 3,
      retryDelayMs: 500,
      pollIntervalMs: 2,
      visibilityTimeoutMs: 5,
      runPublish,
      checkPackage: async () => false,
      sleep,
      now: () => currentTime,
      log,
    });

    expect(code).toBe(1);
    expect(runPublish).toHaveBeenCalledTimes(1);
    expect(currentTime).toBe(5);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('gt@2.28.7'));
  });

  test('stops after maxAttempts when TLOG_CREATE_ENTRY_ERROR persists', async () => {
    const runPublish = vi.fn(async () => ({
      code: 1,
      stdout: REKOR_409_LINE('gt-next'),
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

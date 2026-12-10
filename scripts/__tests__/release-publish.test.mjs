import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  isRetryablePublishFailure,
  publishWithRetries,
} from '../release-publish.mjs';

afterEach(() => {
  vi.restoreAllMocks();
});

const REKOR_CONFLICT =
  '└ TLOG_CREATE_ENTRY_ERROR: error creating tlog entry - (409) an equivalent entry already exists in the transparency log with UUID 108e9186e8c5677a';

// The shape `changeset publish` (@changesets/cli 3) prints when stdout is not a TTY.
function publishOutput(failures) {
  return [
    '\u001b[?25l◇  Successfully published:',
    'gt@2.28.7',
    '\u001b[?25h',
    'Some packages failed to publish:',
    ...failures.flatMap(([tag, error]) => [tag, error]),
    '',
  ].join('\n');
}

const rekorFailure = publishOutput([
  ['gt-node@1.2.3', REKOR_CONFLICT],
  ['@generaltranslation/format@1.2.3', REKOR_CONFLICT],
]);

describe('isRetryablePublishFailure', () => {
  test('accepts output where every failed package hit the Rekor conflict', () => {
    expect(isRetryablePublishFailure(rekorFailure)).toBe(true);
    expect(
      isRetryablePublishFailure(
        rekorFailure.replaceAll('└', '\u001b[2m└\u001b[22m')
      )
    ).toBe(true);
    // changeset prints npm's raw output when it finds no JSON error in it.
    expect(
      isRetryablePublishFailure(
        publishOutput([
          [
            'gt-node@1.2.3',
            '└ (no code): npm error code TLOG_CREATE_ENTRY_ERROR\nnpm error error creating tlog entry - (409) an equivalent entry already exists',
          ],
        ])
      )
    ).toBe(true);
  });

  test.each([
    [
      'another package failed for a different reason',
      publishOutput([
        ['gt-node@1.2.3', REKOR_CONFLICT],
        ['gt-next@1.2.3', '└ E403: 403 Forbidden'],
      ]),
    ],
    [
      'the transparency log failed without a conflict',
      publishOutput([
        [
          'gt-node@1.2.3',
          '└ TLOG_CREATE_ENTRY_ERROR: error creating tlog entry - (500) internal error',
        ],
      ]),
    ],
    ['no package failure is listed', 'Error: no changesets config found\n'],
  ])('rejects output where %s', (_name, output) => {
    expect(isRetryablePublishFailure(output)).toBe(false);
  });
});

describe('publishWithRetries', () => {
  test('publishes again after a Rekor conflict', async () => {
    const publish = vi
      .fn()
      .mockResolvedValueOnce({ code: 1, output: rekorFailure })
      .mockResolvedValueOnce({ code: 0, output: '' });
    const sleep = vi.fn();
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    expect(await publishWithRetries({ publish, sleep })).toBe(0);
    expect(publish).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  test('does not retry another failure', async () => {
    const publish = vi.fn().mockResolvedValue({
      code: 1,
      output: publishOutput([['gt-next@1.2.3', '└ E403: 403 Forbidden']]),
    });

    expect(await publishWithRetries({ publish, sleep: vi.fn() })).toBe(1);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  test('gives up after three attempts', async () => {
    const publish = vi
      .fn()
      .mockResolvedValue({ code: 1, output: rekorFailure });
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    expect(await publishWithRetries({ publish, sleep: vi.fn() })).toBe(1);
    expect(publish).toHaveBeenCalledTimes(3);
  });
});

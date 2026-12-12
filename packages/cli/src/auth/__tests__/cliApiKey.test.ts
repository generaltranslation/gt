import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@generaltranslation/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@generaltranslation/auth')>()),
  hasLogin: vi.fn(),
  createUserTokenProvider: () => ({
    getAccessToken: async () => 'test-session',
    refreshAccessToken: async () => undefined,
  }),
}));

import { Command } from 'commander';
import { ReactCLI } from '../../cli/react.js';
import { hasLogin } from '@generaltranslation/auth';
import { onAuthWarning } from '../warning.js';
import { resolveCliApiKey } from '../cliApiKey.js';
import { loadEnv } from '../../utils/loadEnv.js';

const baseUrl = 'https://api.example.com';

describe('resolveCliApiKey', () => {
  let cwd: string;
  let appDirectory: string;

  beforeEach(() => {
    cwd = process.cwd();
    appDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-cli-api-key-'));
    process.chdir(appDirectory);
    vi.stubEnv('GT_API_KEY', undefined);
    vi.clearAllMocks();
    vi.mocked(hasLogin).mockResolvedValue(true);
  });

  afterEach(() => {
    process.chdir(cwd);
    fs.rmSync(appDirectory, { recursive: true, force: true });
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // gt init saves a translate-only runtime key there for Next.js.
  it('uses the login over a GT_API_KEY from .env.local', async () => {
    fs.writeFileSync('.env.local', 'GT_API_KEY=gtx-runtime\n');
    loadEnv();

    await expect(
      resolveCliApiKey(process.env.GT_API_KEY, baseUrl)
    ).resolves.toBeUndefined();
    expect(hasLogin).toHaveBeenCalledWith({
      baseUrl,
      onWarning: onAuthWarning,
    });
  });

  it('uses a GT_API_KEY from .env.local without a login', async () => {
    vi.mocked(hasLogin).mockResolvedValue(false);
    fs.writeFileSync('.env.local', 'GT_API_KEY=gtx-runtime\n');
    loadEnv();

    await expect(
      resolveCliApiKey(process.env.GT_API_KEY, baseUrl)
    ).resolves.toBe('gtx-runtime');
  });

  it.each([
    ['the .env.local key', 'gtx-api-tooling', 'gtx-api-tooling'],
    ['the session without a key', undefined, 'test-session'],
  ] as const)(
    'sends %s for gt migrate when signed in',
    async (_, key, expected) => {
      vi.stubEnv('GT_PROJECT_ID', undefined);
      vi.stubEnv('GT_API_URL', baseUrl);
      if (key) fs.writeFileSync('.env.local', `GT_API_KEY=${key}\n`);
      loadEnv();
      fs.writeFileSync(
        'gt.config.json',
        JSON.stringify({
          projectId: 'project-1',
          defaultLocale: 'en',
          locales: ['fr'],
          files: { gt: { output: '[locale].json' } },
        })
      );
      fs.writeFileSync('package.json', '{}');
      fs.mkdirSync('src');
      fs.writeFileSync(
        'src/app.tsx',
        "import { useGT } from 'gt-react'; export function App() { const t = useGT(); return t`Save`; }"
      );
      const fetchMock = vi.fn<typeof fetch>(async () =>
        Response.json({
          results: [
            { status: 'ready', data: Buffer.from('{}').toString('base64') },
          ],
        })
      );
      vi.stubGlobal('fetch', fetchMock);
      vi.spyOn(process, 'exit').mockImplementation((code) => {
        throw new Error(`exit ${code}`);
      });
      const program = new Command();
      new ReactCLI(program, 'gt-react').init();
      await program.parseAsync(
        ['migrate', '--from-version', 'old', '--dry-run'],
        { from: 'user' }
      );

      expect(
        fetchMock.mock.calls.map(([request]) =>
          new Request(request).headers.get('authorization')
        )
      ).toEqual([`Bearer ${expected}`]);
      if (!key)
        expect(hasLogin).toHaveBeenCalledWith({
          baseUrl,
          onWarning: onAuthWarning,
        });
    }
  );

  it.each([true, false])(
    'keeps a shell GT_API_KEY over the .env.local one (signed in: %s)',
    async (signedIn) => {
      vi.mocked(hasLogin).mockResolvedValue(signedIn);
      vi.stubEnv('GT_API_KEY', 'gtx-ci');
      fs.writeFileSync('.env.local', 'GT_API_KEY=gtx-runtime\n');
      loadEnv();

      await expect(
        resolveCliApiKey(process.env.GT_API_KEY, baseUrl)
      ).resolves.toBe('gtx-ci');
      expect(hasLogin).not.toHaveBeenCalled();
    }
  );
});

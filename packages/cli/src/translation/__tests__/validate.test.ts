import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getValidateJson, validateProject } from '../validate.js';
import { createInlineUpdates } from '../../react/parse/createInlineUpdates.js';
import { logErrorAndExit } from '../../console/logging.js';
import { Libraries } from '../../types/libraries.js';
import type { Options, Settings } from '../../types/index.js';

vi.mock('../../react/parse/createInlineUpdates.js', () => ({
  createInlineUpdates: vi.fn(),
}));
vi.mock('../extractInline.js', () => ({
  extractInlineFromProject: vi.fn(
    (_pkg, files, _flags, _options, extractPrimary) => extractPrimary(files)
  ),
}));
vi.mock('../../console/logging.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../console/logging.js')>()),
  logErrorAndExit: vi.fn(),
}));

const settings = {
  dictionary: 'dictionary.json',
  files: { gtJson: { parsingFlags: {} } },
  parsingOptions: {},
} as unknown as Options & Settings;

const scanResult = {
  updates: [
    {
      dataFormat: 'ICU' as const,
      source: 'Hello',
      metadata: { hash: 'hash' },
    },
  ],
  errors: [],
  warnings: [],
};

describe('validation of files the scan skipped', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createInlineUpdates).mockImplementation(
      async (...args: Parameters<typeof createInlineUpdates>) => {
        args[5].push('src/decorated.tsx');
        return scanResult;
      }
    );
  });

  it('fails a project validation when a source file could not be parsed', async () => {
    await validateProject(settings, Libraries.GT_REACT);

    expect(logErrorAndExit).toHaveBeenCalledWith(
      expect.stringContaining('src/decorated.tsx')
    );
  });

  it('reports a skipped file given by name as an error', async () => {
    const result = await getValidateJson(settings, Libraries.GT_REACT, [
      'src/decorated.tsx',
    ]);

    expect(result['src/decorated.tsx']).toEqual([
      {
        level: 'error',
        message: 'File could not be parsed, so its content was not validated',
      },
    ]);
  });

  it('reads a Python file given by name as Python, even one a project scan leaves out', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-validate-python-'));
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    const malformed = path.join('tests', 'test_app.py');
    fs.writeFileSync(
      path.join(dir, 'app.py'),
      'from gt_fastapi import t\n\nmsg = t("Hello")\n'
    );
    fs.mkdirSync(path.join(dir, 'tests'));
    fs.writeFileSync(
      path.join(dir, malformed),
      'from gt_fastapi import t\n\nmsg = t("Hello"\n'
    );

    await validateProject(settings, Libraries.GT_FASTAPI, ['app.py']);
    expect(logErrorAndExit).not.toHaveBeenCalled();

    await validateProject(settings, Libraries.GT_FASTAPI, [
      'app.py',
      malformed,
    ]);
    expect(logErrorAndExit).toHaveBeenCalledWith(
      expect.stringContaining(malformed)
    );
    cwd.mockRestore();
  });
});

import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashSource } from 'generaltranslation/id';
import { extract } from '../../functions.js';
import type { Options, Settings } from '../../types/index.js';
import { Libraries } from '../../types/libraries.js';
import { toExtractedEntries } from '../extract.js';

describe('extract', () => {
  let root: string;

  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'gt-extract-')));
    fs.mkdirSync(path.join(root, 'src'));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function settingsFor() {
    return {
      src: [path.join(root, 'src/**/*.tsx')],
      files: { gtJson: { parsingFlags: {} } },
      parsingOptions: {
        conditionNames: ['browser', 'module', 'import', 'require', 'default'],
      },
    } as unknown as Options & Settings;
  }

  it("returns each message with its id, context, maxChars and the source files that hold it, keyed by the source file's hash", async () => {
    const page = `import { T } from 'gt-react';
export const Page = () => (
  <>
    <T id="save" context="button" maxChars={10}>Save</T>
    <T>Cancel</T>
  </>
);
`;
    fs.writeFileSync(path.join(root, 'src/page.tsx'), page);
    fs.writeFileSync(
      path.join(root, 'src/other.tsx'),
      page.replace('Page', 'Other')
    );

    const result = await extract(settingsFor(), Libraries.GT_REACT);

    const saveHash = hashSource({
      source: 'Save',
      context: 'button',
      maxChars: 10,
      dataFormat: 'JSX',
    });
    const cancelHash = hashSource({ source: 'Cancel', dataFormat: 'JSX' });
    expect(result).toEqual({
      entries: {
        [saveHash]: {
          source: 'Save',
          dataFormat: 'JSX',
          id: 'save',
          context: 'button',
          maxChars: 10,
          filePaths: [
            path.join('src', 'other.tsx'),
            path.join('src', 'page.tsx'),
          ],
        },
        [cancelHash]: {
          source: 'Cancel',
          dataFormat: 'JSX',
          filePaths: [
            path.join('src', 'other.tsx'),
            path.join('src', 'page.tsx'),
          ],
        },
      },
      errors: [],
      warnings: [],
      skippedFiles: [],
    });
  });

  it('writes file paths with forward slashes on every platform', () => {
    const entries = toExtractedEntries([
      {
        dataFormat: 'ICU',
        source: 'Save',
        metadata: {
          hash: 'a',
          filePaths: [
            path.join('src', 'a0', 'x.ts'),
            path.join('src', 'a', 'x.ts'),
          ],
        },
      },
    ]);

    expect(entries.a?.filePaths).toEqual(['src/a/x.ts', 'src/a0/x.ts']);
  });

  it('reports a file it could not parse instead of exiting', async () => {
    fs.writeFileSync(
      path.join(root, 'src/broken.tsx'),
      "import { T } from 'gt-react';\nexport const = <T>Broken</T>;"
    );

    const result = await extract(settingsFor(), Libraries.GT_REACT);

    expect(result).toEqual({
      entries: {},
      errors: [],
      warnings: [],
      skippedFiles: [path.join(root, 'src/broken.tsx')],
    });
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { postProcessTranslations } from '../translate.js';
import {
  clearDownloaded,
  recordDownloaded,
  type DownloadMeta,
} from '../../../state/recentDownloads.js';
import { hashStringSync } from '../../../utils/hash.js';
import type { Settings } from '../../../types/index.js';

const PAGE = `<Tabs>
<Tab title="A">
## Référence {#reference}

![A](/images/en/a.png)
</Tab>
</Tabs>
`;
const EDITED_PAGE = `Edited\n\n${PAGE}`;
const GUIDE = 'docs/fr/guide.mdx';
const INTRO = 'docs/fr/intro.mdx';
const meta = (fileId: string, fileFormat: 'PNG' | 'MDX'): DownloadMeta => ({
  branchId: 'branch-1',
  fileId,
  versionId: 'version-2',
  locale: 'fr',
  fileFormat,
});

describe('postProcessTranslations with a translated image', () => {
  const cwd = process.cwd();
  let dir: string;

  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gt-image-')));
    process.chdir(dir);
    for (const folder of ['docs/en', 'docs/fr', 'images/en', 'images/fr']) {
      fs.mkdirSync(folder, { recursive: true });
    }
    for (const page of ['guide', 'intro']) {
      fs.writeFileSync(`docs/en/${page}.mdx`, PAGE);
    }
    fs.writeFileSync(GUIDE, PAGE);
    fs.writeFileSync(INTRO, EDITED_PAGE);
    fs.writeFileSync('images/en/a.png', 'source');
    fs.writeFileSync('images/fr/a.png', 'translated');
    fs.writeFileSync(
      'gt-lock.json',
      JSON.stringify({
        version: 2,
        branchId: 'branch-1',
        entries: ['guide', 'intro'].map((page) => ({
          fileId: hashStringSync(`docs/en/${page}.mdx`),
          versionId: 'version-1',
          translations: { fr: { postProcessHash: hashStringSync(PAGE) } },
        })),
      })
    );
  });

  afterEach(() => {
    clearDownloaded();
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const settings = () =>
    ({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      files: {
        resolvedPaths: {
          mdx: ['guide', 'intro'].map((page) =>
            path.resolve(`docs/en/${page}.mdx`)
          ),
          png: [path.resolve('images/en/a.png')],
        },
        placeholderPaths: {
          mdx: ['guide', 'intro'].map((page) =>
            path.resolve(`docs/[locale]/${page}.mdx`)
          ),
          png: [path.resolve('images/[locale]/a.png')],
        },
        transformPaths: {},
        transformFormats: {},
      },
      options: {
        experimentalLocalizeStaticUrls: true,
        experimentalAddHeaderAnchorIds: 'mintlify',
        docsUrlPattern: '/docs/[locale]',
      },
    }) as unknown as Settings;

  const recordedHash = (fileId: string): string | undefined =>
    JSON.parse(fs.readFileSync('gt-lock.json', 'utf8')).entries.find(
      (entry: { fileId: string }) => entry.fileId === fileId
    )?.translations.fr.postProcessHash;

  it.each([
    ['with its metadata', meta('image', 'PNG')],
    ['streamed to disk', { branchId: 'branch-1' }],
  ])(
    'points the pages on disk at one downloaded after them, %s',
    async (_, image) => {
      recordDownloaded('images/fr/a.png', image);

      await postProcessTranslations(settings(), new Set(['images/fr/a.png']));

      const guide = fs.readFileSync(GUIDE, 'utf8');
      expect(guide).toContain('![A](/images/fr/a.png)');
      // Mintlify reads a custom heading ID at up to three spaces of indentation.
      expect(guide).toMatch(/^ {0,3}## Référence \{#reference\}$/m);
      expect(recordedHash(hashStringSync('docs/en/guide.mdx'))).toBe(
        hashStringSync(guide)
      );

      // A page with a local edit is still one: its recorded hash stays.
      expect(fs.readFileSync(INTRO, 'utf8')).toContain('/images/fr/a.png');
      expect(recordedHash(hashStringSync('docs/en/intro.mdx'))).toBe(
        hashStringSync(PAGE)
      );
      expect(recordedHash('image') !== undefined).toBe('fileId' in image);
    }
  );

  it('leaves the other pages on disk alone when none was downloaded', async () => {
    recordDownloaded(GUIDE, meta(hashStringSync('docs/en/guide.mdx'), 'MDX'));

    await postProcessTranslations(settings(), new Set([GUIDE]));

    expect(fs.readFileSync(GUIDE, 'utf8')).toContain('/images/fr/a.png');
    expect(fs.readFileSync(INTRO, 'utf8')).toBe(EDITED_PAGE);
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { postProcessTranslations } from '../translate.js';
import type { Settings } from '../../../types/index.js';
import flattenJsonFiles from '../../../utils/flattenJsonFiles.js';
import { postprocessMintlify } from '../../../formats/files/postprocess/mintlify.js';
import { persistPostProcessHashes } from '../../../utils/persistPostprocessHashes.js';
import localizeStaticUrls from '../../../utils/localizeStaticUrls.js';
import { getDownloadedMeta } from '../../../state/recentDownloads.js';
import { hashStringSync } from '../../../utils/hash.js';

vi.mock('../../../utils/flattenJsonFiles.js', () => ({
  default: vi.fn(),
}));
vi.mock('../../../formats/files/postprocess/mintlify.js', () => ({
  postprocessMintlify: vi.fn(),
}));
vi.mock('../../../utils/localizeStaticUrls.js', () => ({
  default: vi.fn(),
}));
vi.mock('../../../utils/localizeRelativeAssets.js', () => ({
  default: vi.fn(),
}));
vi.mock('../../../utils/processAnchorIds.js', () => ({
  default: vi.fn(),
}));
vi.mock('../../../utils/localizeStaticImports.js', () => ({
  default: vi.fn(),
}));
vi.mock('../../../fs/copyFile.js', () => ({
  default: vi.fn(),
}));
vi.mock('../../../state/recentDownloads.js', () => ({
  getDownloadedMeta: vi.fn(() => new Map()),
}));
vi.mock('../../../utils/persistPostprocessHashes.js', () => ({
  persistPostProcessHashes: vi.fn(),
}));

function makeSettings(): Settings {
  return {
    defaultLocale: 'en',
    locales: ['fr'],
    files: {
      resolvedPaths: {
        pot: [path.resolve('locales/en/messages.pot')],
        json: [path.resolve('locales/en/messages.json')],
      },
      placeholderPaths: {
        pot: [path.resolve('locales/[locale]/messages.pot')],
        json: [path.resolve('locales/[locale]/messages.json')],
      },
      transformPaths: {},
      transformFormats: {
        pot: 'PO',
      },
      publishPaths: new Set(),
      unpublishPaths: new Set(),
      requiresReviewPaths: new Set(),
      parsingFlags: {},
      gtJson: {
        parsingFlags: {},
      },
    },
    options: {
      experimentalFlattenJsonFiles: true,
    },
  } as Settings;
}

describe('postProcessTranslations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('skips postprocessing only for files transformed to another format', async () => {
    await postProcessTranslations(
      makeSettings(),
      new Set(['locales/fr/messages.po', 'locales/fr/messages.json'])
    );

    expect(postprocessMintlify).toHaveBeenCalledWith(
      expect.anything(),
      new Set(['locales/fr/messages.json'])
    );
    expect(flattenJsonFiles).toHaveBeenCalledWith(
      expect.anything(),
      new Set(['locales/fr/messages.json'])
    );
    expect(persistPostProcessHashes).toHaveBeenCalledWith(
      expect.anything(),
      new Set(['locales/fr/messages.json']),
      expect.anything()
    );
  });
});

describe('postProcessTranslations: a translated image downloaded without its pages', () => {
  const cwd = process.cwd();
  let dir: string;
  const imageMeta = {
    branchId: 'branch-1',
    fileId: 'image',
    versionId: 'image-version',
    locale: 'fr',
    fileFormat: 'PNG' as const,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gt-pages-')));
    process.chdir(dir);
    fs.mkdirSync('docs/fr', { recursive: true });
    fs.writeFileSync('docs/fr/guide.mdx', '![A](/images/en/a.png)');
    fs.writeFileSync('docs/fr/intro.mdx', 'Edited ![A](/images/en/a.png)');
    fs.writeFileSync(
      'gt-lock.json',
      JSON.stringify({
        version: 2,
        branchId: 'branch-1',
        entries: [
          {
            fileId: hashStringSync('docs/en/guide.mdx'),
            versionId: 'guide-version',
            translations: {
              fr: { postProcessHash: hashStringSync('![A](/images/en/a.png)') },
            },
          },
          {
            fileId: hashStringSync('docs/en/intro.mdx'),
            versionId: 'intro-version',
            translations: {
              fr: { postProcessHash: hashStringSync('![A](/images/en/a.png)') },
            },
          },
        ],
      })
    );
  });

  afterEach(() => {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const settings = () =>
    ({
      defaultLocale: 'en',
      locales: ['fr'],
      files: {
        resolvedPaths: {
          mdx: ['guide', 'intro', 'missing'].map((page) =>
            path.resolve(`docs/en/${page}.mdx`)
          ),
          png: [path.resolve('images/en/a.png')],
        },
        placeholderPaths: {
          mdx: ['guide', 'intro', 'missing'].map((page) =>
            path.resolve(`docs/[locale]/${page}.mdx`)
          ),
          png: [path.resolve('images/[locale]/a.png')],
        },
        transformPaths: {},
        transformFormats: {},
      },
      options: { experimentalLocalizeStaticUrls: true },
    }) as unknown as Settings;

  it('localizes the pages on disk again, and records the hash of those without a local edit', async () => {
    vi.mocked(getDownloadedMeta).mockReturnValue(
      new Map([['images/fr/a.png', [imageMeta]]])
    );

    await postProcessTranslations(settings(), new Set(['images/fr/a.png']));

    const pages = new Set([
      'images/fr/a.png',
      'docs/fr/guide.mdx',
      'docs/fr/intro.mdx',
    ]);
    expect(localizeStaticUrls).toHaveBeenCalledWith(
      expect.anything(),
      ['fr'],
      pages
    );
    expect(persistPostProcessHashes).toHaveBeenCalledWith(
      expect.anything(),
      pages,
      new Map([
        ['images/fr/a.png', [imageMeta]],
        [
          'docs/fr/guide.mdx',
          [
            {
              branchId: 'branch-1',
              fileId: hashStringSync('docs/en/guide.mdx'),
              versionId: 'guide-version',
              locale: 'fr',
              fileFormat: 'MDX',
            },
          ],
        ],
      ])
    );
  });

  it('localizes only what was downloaded when no image was', async () => {
    vi.mocked(getDownloadedMeta).mockReturnValue(
      new Map([['docs/fr/guide.mdx', [{ ...imageMeta, fileFormat: 'MDX' }]]])
    );

    await postProcessTranslations(settings(), new Set(['docs/fr/guide.mdx']));

    expect(localizeStaticUrls).toHaveBeenCalledWith(
      expect.anything(),
      ['fr'],
      new Set(['docs/fr/guide.mdx'])
    );
  });
});

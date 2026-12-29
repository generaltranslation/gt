import path from 'node:path';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { handleTranslate, postProcessTranslations } from '../translate.js';
import type { Settings, TranslateFlags } from '../../../types/index.js';
import { localizeStaticUrls } from '../../../utils/localizeStaticUrls.js';
import { relocalizeStaticAssetUrls } from '../../../utils/relocalizeStaticAssetUrls.js';
import { processAnchorIds } from '../../../utils/processAnchorIds.js';
import { flattenJsonFiles } from '../../../utils/flattenJsonFiles.js';
import { postprocessMintlify } from '../../../formats/files/postprocess/mintlify.js';
import {
  persistPostProcessHashes,
  persistRelocalizedStaticAssetHashes,
} from '../../../utils/persistPostprocessHashes.js';
import { runDownloadWorkflow } from '../../../workflows/download.js';

vi.mock('../../../workflows/download.js', () => ({
  runDownloadWorkflow: vi.fn(),
}));

vi.mock('../../../utils/flattenJsonFiles.js', () => ({
  flattenJsonFiles: vi.fn(),
}));
vi.mock('../../../formats/files/postprocess/mintlify.js', () => ({
  postprocessMintlify: vi.fn(),
}));
vi.mock('../../../utils/localizeStaticUrls.js', () => ({
  localizeStaticUrls: vi.fn(),
}));
vi.mock('../../../utils/relocalizeStaticAssetUrls.js', () => ({
  relocalizeStaticAssetUrls: vi.fn(async () => []),
}));
vi.mock('../../../utils/localizeRelativeAssets.js', () => ({
  localizeRelativeAssets: vi.fn(),
}));
vi.mock('../../../utils/processAnchorIds.js', () => ({
  processAnchorIds: vi.fn(),
}));
vi.mock('../../../utils/localizeStaticImports.js', () => ({
  localizeStaticImports: vi.fn(),
}));
vi.mock('../../../fs/copyFile.js', () => ({
  copyFile: vi.fn(),
}));
vi.mock('../../../state/recentDownloads.js', () => ({
  getDownloadedMeta: vi.fn(() => new Map()),
}));
vi.mock('../../../utils/persistPostprocessHashes.js', () => ({
  persistPostProcessHashes: vi.fn(),
  persistRelocalizedStaticAssetHashes: vi.fn(),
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

  it.each([
    [true, undefined, 1, 0],
    [{ skipUntranslatedPages: true }, undefined, 1, 0],
    [false, { format: 'mintlify', mode: 'preserve' }, 0, 1],
    [true, { format: 'mintlify', mode: 'generate' }, 1, 1],
  ] as const)(
    'localizes URLs (%j) independently of heading IDs (%s)',
    async (urls, ids, urlCalls, idCalls) => {
      await postProcessTranslations({
        ...makeSettings(),
        options: {
          localizeStaticUrls: urls,
          headingIds: ids,
        },
      });
      expect(localizeStaticUrls).toHaveBeenCalledTimes(urlCalls);
      expect(processAnchorIds).toHaveBeenCalledTimes(idCalls);
    }
  );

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

  it('persists pages relocalized by newly downloaded assets', async () => {
    const downloaded = new Set(['images/fr/guide.png']);
    const changes = [
      {
        filePath: 'docs/fr/guide.mdx',
        sourcePath: 'docs/guide.mdx',
        locale: 'fr',
        previousContent: 'before',
        content: 'after',
      },
    ];
    vi.mocked(relocalizeStaticAssetUrls).mockResolvedValue(changes);

    await postProcessTranslations(makeSettings(), downloaded);

    expect(relocalizeStaticAssetUrls).toHaveBeenCalledWith(
      expect.anything(),
      downloaded
    );
    expect(persistRelocalizedStaticAssetHashes).toHaveBeenCalledWith(
      expect.anything(),
      changes
    );
  });
});

describe('handleTranslate', () => {
  afterEach(() => {
    process.exitCode = undefined;
  });

  it.each([
    [false, 1],
    [true, undefined],
  ])(
    'sets exit code %s → %s from the download result',
    async (downloaded, exitCode) => {
      vi.mocked(runDownloadWorkflow).mockResolvedValue(downloaded);

      await handleTranslate(
        { timeout: 1 } as TranslateFlags,
        makeSettings(),
        {},
        undefined,
        undefined
      );

      expect(process.exitCode).toBe(exitCode);
    }
  );
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { collectFiles } from '../collectFiles.js';
import { hashStringSync } from '../../../utils/hash.js';
import { TEMPLATE_FILE_ID } from '../../../utils/constants.js';
import type { Settings, TranslateFlags } from '../../../types/index.js';
import type { Updates } from 'generaltranslation';

vi.mock('../aggregateFiles.js', () => ({
  aggregateFiles: vi.fn(async () => ({
    files: [],
    publishMap: new Map<string, boolean>(),
  })),
}));

vi.mock('../../../translation/stage.js', () => ({
  aggregateInlineTranslations: vi.fn(),
}));

import { aggregateInlineTranslations } from '../../../translation/stage.js';

const makeSettings = (overrides: Partial<Settings> = {}): Settings =>
  ({
    defaultLocale: 'en',
    locales: ['es'],
    publish: false,
    files: {
      resolvedPaths: {},
      placeholderPaths: { gt: '/project/i18n/[locale].json' },
      transformPaths: {},
      transformFormats: {},
      publishPaths: new Set<string>(),
      unpublishPaths: new Set<string>(),
      requiresReviewPaths: new Set<string>(),
      parsingFlags: {},
      gtJson: { parsingFlags: {} },
    },
    ...overrides,
  }) as unknown as Settings;

const makeUpdates = (
  entries: Array<{ hash: string; requiresReview?: boolean }>
): Updates =>
  entries.map(({ hash, requiresReview }) => ({
    dataFormat: 'JSX' as const,
    source: ['Hello'],
    metadata: {
      hash,
      ...(requiresReview !== undefined && { requiresReview }),
    },
  }));

const getGtFile = async (settings: Settings) => {
  const { files } = await collectFiles(
    {} as TranslateFlags,
    settings,
    'gt-react'
  );
  return files.find((f) => f.fileId === TEMPLATE_FILE_ID);
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('collectFiles GTJSON', () => {
  it('keys inline entries by hash while preserving custom id metadata', async () => {
    vi.mocked(aggregateInlineTranslations).mockResolvedValue([
      {
        dataFormat: 'ICU',
        source: 'Hello',
        metadata: { id: 'custom-id', hash: 'content-hash' },
      },
    ]);

    const gtFile = await getGtFile(makeSettings({ publish: true }));

    expect(JSON.parse(gtFile!.content)).toEqual({ 'content-hash': 'Hello' });
    expect(gtFile!.formatMetadata).toEqual({
      'content-hash': {
        id: 'custom-id',
        hash: 'content-hash',
        dataFormat: 'ICU',
      },
    });
  });

  it('keeps the metadata of a dictionary entry and a message that share a hash', async () => {
    vi.mocked(aggregateInlineTranslations).mockResolvedValue([
      {
        dataFormat: 'ICU',
        source: 'Save',
        metadata: { id: 'saveButton', hash: 'shared-hash' },
      },
      {
        dataFormat: 'ICU',
        source: 'Save',
        metadata: { hash: 'shared-hash', filePaths: ['src/App.tsx'] },
      },
    ]);

    const gtFile = await getGtFile(makeSettings({ publish: true }));

    expect(JSON.parse(gtFile!.content)).toEqual({ 'shared-hash': 'Save' });
    expect(gtFile!.formatMetadata).toEqual({
      'shared-hash': {
        id: 'saveButton',
        hash: 'shared-hash',
        filePaths: ['src/App.tsx'],
        dataFormat: 'ICU',
      },
    });
  });

  it('changes the versionId when a dictionary entry starts sharing the hash of a message', async () => {
    const message = {
      dataFormat: 'ICU' as const,
      source: 'Save',
      metadata: { hash: 'shared-hash', filePaths: ['src/App.tsx'] },
    };
    const dictionaryEntry = (id: string) => ({
      dataFormat: 'ICU' as const,
      source: 'Save',
      metadata: { id, hash: 'shared-hash' },
    });
    const stage = async (updates: Updates) => {
      vi.mocked(aggregateInlineTranslations).mockResolvedValue(
        structuredClone(updates)
      );
      return getGtFile(makeSettings());
    };

    const messageOnly = await stage([message]);
    const shared = await stage([dictionaryEntry('saveButton'), message]);
    const renamed = await stage([dictionaryEntry('save'), message]);

    expect(messageOnly?.versionId).toBe(
      hashStringSync(JSON.stringify(['shared-hash']))
    );
    expect(shared?.versionId).not.toBe(messageOnly?.versionId);
    expect(renamed?.versionId).not.toBe(shared?.versionId);
    expect(shared?.formatMetadata).toEqual({
      'shared-hash': expect.objectContaining({ id: 'saveButton' }),
    });
  });

  it('uploads MESSAGE_TREE sources as GTJSON tree values', async () => {
    const tree = 'Save';
    vi.mocked(aggregateInlineTranslations).mockResolvedValue([
      {
        dataFormat: 'MESSAGE_TREE',
        source: tree,
        metadata: { hash: 'tree-hash', context: 'button' },
      },
    ]);

    const gtFile = await getGtFile(makeSettings({ publish: true }));

    expect(JSON.parse(gtFile!.content)).toEqual({ 'tree-hash': tree });
    expect(gtFile!.formatMetadata).toEqual({
      'tree-hash': {
        hash: 'tree-hash',
        context: 'button',
        dataFormat: 'MESSAGE_TREE',
      },
    });
  });
});

describe('collectFiles GTJSON requiresReview', () => {
  it('keeps the legacy versionId when nothing requires review', async () => {
    vi.mocked(aggregateInlineTranslations).mockResolvedValue(
      makeUpdates([{ hash: 'aaa' }, { hash: 'bbb' }])
    );
    const gtFile = await getGtFile(makeSettings());

    expect(gtFile?.versionId).toBe(
      hashStringSync(JSON.stringify(['aaa', 'bbb']))
    );
    const metadata = gtFile?.formatMetadata as Record<
      string,
      { requires_review?: boolean }
    >;
    expect(metadata.aaa.requires_review).toBeUndefined();
    expect(metadata.bbb.requires_review).toBeUndefined();
  });

  it('materializes the top-level default into component metadata', async () => {
    vi.mocked(aggregateInlineTranslations).mockResolvedValue(
      makeUpdates([{ hash: 'aaa' }, { hash: 'bbb', requiresReview: false }])
    );
    const gtFile = await getGtFile(makeSettings({ requiresReview: true }));

    const metadata = gtFile?.formatMetadata as Record<
      string,
      { requires_review?: boolean }
    >;
    // no prop -> inherits default true
    expect(metadata.aaa.requires_review).toBe(true);
    // explicit false prop wins over the default
    expect(metadata.bbb.requires_review).toBe(false);
  });

  it('keeps an explicit true prop without a default', async () => {
    vi.mocked(aggregateInlineTranslations).mockResolvedValue(
      makeUpdates([{ hash: 'aaa', requiresReview: true }, { hash: 'bbb' }])
    );
    const gtFile = await getGtFile(makeSettings());

    const metadata = gtFile?.formatMetadata as Record<
      string,
      { requires_review?: boolean }
    >;
    expect(metadata.aaa.requires_review).toBe(true);
    expect(metadata.bbb.requires_review).toBeUndefined();
  });

  it('changes the versionId when effective review flags change', async () => {
    vi.mocked(aggregateInlineTranslations).mockResolvedValue(
      makeUpdates([{ hash: 'aaa' }, { hash: 'bbb' }])
    );
    const withoutReview = await getGtFile(makeSettings());

    vi.mocked(aggregateInlineTranslations).mockResolvedValue(
      makeUpdates([{ hash: 'aaa' }, { hash: 'bbb' }])
    );
    const withReview = await getGtFile(makeSettings({ requiresReview: true }));

    expect(withoutReview?.versionId).not.toBe(withReview?.versionId);
  });

  it('changes the versionId when a single component opts out', async () => {
    vi.mocked(aggregateInlineTranslations).mockResolvedValue(
      makeUpdates([{ hash: 'aaa' }, { hash: 'bbb' }])
    );
    const allReview = await getGtFile(makeSettings({ requiresReview: true }));

    vi.mocked(aggregateInlineTranslations).mockResolvedValue(
      makeUpdates([{ hash: 'aaa' }, { hash: 'bbb', requiresReview: false }])
    );
    const partialReview = await getGtFile(
      makeSettings({ requiresReview: true })
    );

    expect(allReview?.versionId).not.toBe(partialReview?.versionId);
  });
});

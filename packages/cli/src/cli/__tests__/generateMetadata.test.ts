import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Updates } from 'generaltranslation';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashSource } from 'generaltranslation/id';
import {
  buildSourceMetadata,
  deriveMetadataPath,
  findSourceOnlyOutputConflict,
} from '../generateMetadata.js';
import { aggregateInlineTranslations } from '../../translation/stage.js';
import { GT_PARSING_FLAGS_DEFAULT } from '../../config/defaults.js';
import { Libraries } from '../../types/libraries.js';
import type { Settings } from '../../types/index.js';

describe('deriveMetadataPath', () => {
  it.each([
    ['public/_gt/en.json', 'public/_gt/en.metadata.json'],
    ['public/_gt/en-US.JSON', 'public/_gt/en-US.metadata.json'],
    ['public/_gt/en.catalog', 'public/_gt/en.catalog.metadata.json'],
  ])('derives %s -> %s', (input, expected) => {
    expect(deriveMetadataPath(input)).toBe(expected);
  });
});

describe('buildSourceMetadata', () => {
  it('uses the single-entry shape for unique or same-id occurrences and omits review/snippet fields', () => {
    const updates = [
      {
        dataFormat: 'JSX',
        source: 'Save',
        metadata: {
          hash: 'h1',
          id: 'common.save',
          context: 'primary action',
          maxChars: 16,
          requiresReview: true,
          sourceCode: { 'src/b.tsx': [] },
          filePaths: ['src\\b.tsx'],
        },
      },
      {
        dataFormat: 'JSX',
        source: 'Save',
        metadata: {
          hash: 'h1',
          id: 'common.save',
          context: 'primary action',
          maxChars: 16,
          filePaths: ['src/a.tsx', 'src/b.tsx'],
        },
      },
      {
        dataFormat: 'MESSAGE_TREE',
        source: 'Cancel',
        metadata: {
          hash: 'h2',
          filePaths: ['src/z.ts'],
        },
      },
      {
        dataFormat: 'MESSAGE_TREE',
        source: 'Cancel',
        metadata: {
          hash: 'h2',
          filePaths: ['src/a.ts'],
        },
      },
    ] as unknown as Updates;

    expect(buildSourceMetadata(updates, ['h2', 'h1'])).toEqual({
      h2: {
        dataFormat: 'MESSAGE_TREE',
        filePaths: ['src/a.ts', 'src/z.ts'],
      },
      h1: {
        dataFormat: 'JSX',
        id: 'common.save',
        context: 'primary action',
        maxChars: 16,
        filePaths: ['src/a.tsx', 'src/b.tsx'],
      },
    });
  });

  it('preserves distinct IDs and mixed named/anonymous occurrences deterministically', () => {
    const updates = [
      {
        dataFormat: 'JSX',
        source: 'Continue',
        metadata: { hash: 'h1', filePaths: ['src/modal.tsx'] },
      },
      {
        dataFormat: 'JSX',
        source: 'Continue',
        metadata: {
          hash: 'h1',
          id: 'wizard.next',
          filePaths: ['src/wizard.tsx'],
        },
      },
      {
        dataFormat: 'JSX',
        source: 'Continue',
        metadata: {
          hash: 'h1',
          id: 'auth.next',
          filePaths: ['src/auth/login.tsx'],
        },
      },
      {
        dataFormat: 'ICU',
        source: 'Close',
        metadata: { hash: 'h2', id: 'dialog.close' },
      },
      {
        dataFormat: 'ICU',
        source: 'Close',
        metadata: { hash: 'h2', id: 'banner.close' },
      },
    ] as unknown as Updates;

    expect(buildSourceMetadata(updates, ['h1', 'h2'])).toEqual({
      h1: {
        dataFormat: 'JSX',
        filePaths: ['src/auth/login.tsx', 'src/modal.tsx', 'src/wizard.tsx'],
        occurrences: [
          { id: 'auth.next', filePaths: ['src/auth/login.tsx'] },
          { id: 'wizard.next', filePaths: ['src/wizard.tsx'] },
          { filePaths: ['src/modal.tsx'] },
        ],
      },
      h2: {
        dataFormat: 'ICU',
        occurrences: [{ id: 'banner.close' }, { id: 'dialog.close' }],
      },
    });
  });
});

describe('findSourceOnlyOutputConflict', () => {
  const baseSettings = (root: string): Settings =>
    ({
      config: path.join(root, 'gt.config.json'),
      defaultLocale: 'en',
      locales: ['es', 'fr'],
      files: {
        placeholderPaths: { gt: path.join(root, 'public/_gt/[locale].json') },
        resolvedPaths: {
          json: [path.join(root, 'content/en.json')],
        },
      },
    }) as unknown as Settings;

  it('allows isolated source and metadata outputs', () => {
    const root = '/tmp/gt-project';
    const settings = baseSettings(root);
    expect(
      findSourceOnlyOutputConflict(
        [
          path.join(root, 'public/_gt/en.json'),
          path.join(root, 'public/_gt/en.metadata.json'),
        ],
        settings,
        path.join(root, 'src/dictionary.json')
      )
    ).toBeUndefined();
  });

  it('detects collisions with target locales, config, dictionary, and file inputs', () => {
    const root = '/tmp/gt-project';
    const settings = baseSettings(root);

    // Target locale collision when [locale] placeholder is omitted
    const sharedSettings = {
      ...settings,
      files: {
        ...settings.files,
        placeholderPaths: { gt: path.join(root, 'public/_gt/shared.json') },
      },
    };
    expect(
      findSourceOnlyOutputConflict(
        [path.join(root, 'public/_gt/shared.json')],
        sharedSettings
      )?.reason
    ).toContain('target locale "es"');

    // Target locale colliding with derived metadata path
    const metadataLocaleSettings = {
      ...settings,
      locales: ['en.metadata'],
    };
    expect(
      findSourceOnlyOutputConflict(
        [
          path.join(root, 'public/_gt/en.json'),
          path.join(root, 'public/_gt/en.metadata.json'),
        ],
        metadataLocaleSettings
      )?.reason
    ).toContain('target locale "en.metadata"');

    // Dictionary collision
    expect(
      findSourceOnlyOutputConflict(
        [path.join(root, 'src/dictionary.json')],
        settings,
        path.join(root, 'src/dictionary.json')
      )?.reason
    ).toContain('dictionary');

    // Configured file-translation source collision
    expect(
      findSourceOnlyOutputConflict(
        [path.join(root, 'content/en.json')],
        settings
      )?.reason
    ).toContain('json source file');
  });
});

describe('gt-next real extraction with --source-only --metadata', () => {
  const cwd = process.cwd();
  let projectDir: string | undefined;

  afterEach(() => {
    process.chdir(cwd);
    if (projectDir) {
      fs.rmSync(projectDir, { recursive: true, force: true });
      projectDir = undefined;
    }
    vi.restoreAllMocks();
  });

  it('extracts Next JSX <T>, t, and msg with duplicate-hash occurrences preserved', async () => {
    projectDir = fs.mkdtempSync(path.join(tmpdir(), 'gt-next-meta-'));
    fs.mkdirSync(path.join(projectDir, 'src'), { recursive: true });

    fs.writeFileSync(
      path.join(projectDir, 'src/header.tsx'),
      `import { T, useGT } from 'gt-next';
export function Header() {
  const t = useGT();
  return (
    <div>
      <T id="header.save" context="nav button" maxChars={20}>Save</T>
      <span>{t({ context: 'greeting', maxChars: 40 })\`Hello, \${{ name: 'Ada' }}\`}</span>
    </div>
  );
}
`
    );

    fs.writeFileSync(
      path.join(projectDir, 'src/footer.tsx'),
      `import { T, msg } from 'gt-next';
export const cta = msg({ context: 'cta' })\`Get started\`;
export function Footer() {
  return (
    <div>
      <T id="footer.save" context="nav button" maxChars={20}>Save</T>
      <T context="nav button" maxChars={20}>Save</T>
    </div>
  );
}
`
    );

    process.chdir(projectDir);

    const settings = {
      config: path.join(projectDir, 'gt.config.json'),
      configDirectory: projectDir,
      defaultLocale: 'en',
      locales: ['es'],
      src: ['src/**/*.{ts,tsx}'],
      files: {
        resolvedPaths: {},
        placeholderPaths: {
          gt: path.join(projectDir, 'public/_gt/[locale].json'),
        },
        transformPaths: {},
        transformFormats: {},
        publishPaths: new Set<string>(),
        unpublishPaths: new Set<string>(),
        requiresReviewPaths: new Set<string>(),
        parsingFlags: {},
        gtJson: {
          parsingFlags: GT_PARSING_FLAGS_DEFAULT,
        },
      },
      parsingOptions: {},
    } as unknown as Settings;

    const skippedFiles: string[] = [];
    const { updates } = await aggregateInlineTranslations(
      {
        dryRun: false,
        timeout: 300,
        sourceOnly: true,
        metadata: true,
      },
      settings,
      Libraries.GT_NEXT,
      skippedFiles
    );

    expect(skippedFiles).toEqual([]);

    const saveHash = hashSource({
      source: 'Save',
      context: 'nav button',
      maxChars: 20,
      dataFormat: 'JSX',
    });
    const ctaHash = hashSource({
      source: 'Get started',
      context: 'cta',
      dataFormat: 'MESSAGE_TREE',
    });
    const greetingUpdate = updates.find(
      (u) => u.metadata.context === 'greeting'
    );
    expect(greetingUpdate?.metadata.hash).toBeTruthy();
    const greetingHash = greetingUpdate!.metadata.hash!;

    const metadata = buildSourceMetadata(updates, [
      saveHash,
      greetingHash,
      ctaHash,
    ]);

    expect(metadata).toEqual({
      [saveHash]: {
        dataFormat: 'JSX',
        context: 'nav button',
        maxChars: 20,
        filePaths: ['src/footer.tsx', 'src/header.tsx'],
        occurrences: [
          { id: 'footer.save', filePaths: ['src/footer.tsx'] },
          { id: 'header.save', filePaths: ['src/header.tsx'] },
          { filePaths: ['src/footer.tsx'] },
        ],
      },
      [greetingHash]: {
        dataFormat: 'MESSAGE_TREE',
        context: 'greeting',
        maxChars: 40,
        filePaths: ['src/header.tsx'],
      },
      [ctaHash]: {
        dataFormat: 'MESSAGE_TREE',
        context: 'cta',
        filePaths: ['src/footer.tsx'],
      },
    });
  });

  it('does not allow --ignore-errors to suppress scan errors in --source-only mode', async () => {
    projectDir = fs.mkdtempSync(path.join(tmpdir(), 'gt-next-err-'));
    fs.mkdirSync(path.join(projectDir, 'src'), { recursive: true });

    fs.writeFileSync(
      path.join(projectDir, 'src/conflict.tsx'),
      `import { T } from 'gt-next';
export function Conflict() {
  return (
    <div>
      <T id="dup">First</T>
      <T id="dup">Second</T>
    </div>
  );
}
`
    );

    process.chdir(projectDir);
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit');
    }) as never);

    const settings = {
      config: path.join(projectDir, 'gt.config.json'),
      configDirectory: projectDir,
      defaultLocale: 'en',
      locales: ['es'],
      src: ['src/**/*.{ts,tsx}'],
      files: {
        resolvedPaths: {},
        placeholderPaths: {
          gt: path.join(projectDir, 'public/_gt/[locale].json'),
        },
        transformPaths: {},
        transformFormats: {},
        publishPaths: new Set<string>(),
        unpublishPaths: new Set<string>(),
        requiresReviewPaths: new Set<string>(),
        parsingFlags: {},
        gtJson: {
          parsingFlags: GT_PARSING_FLAGS_DEFAULT,
        },
      },
      parsingOptions: {},
    } as unknown as Settings;

    await expect(
      aggregateInlineTranslations(
        {
          dryRun: false,
          timeout: 300,
          sourceOnly: true,
          metadata: true,
          ignoreErrors: true,
        },
        settings,
        Libraries.GT_NEXT,
        []
      )
    ).rejects.toThrow('process.exit');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});

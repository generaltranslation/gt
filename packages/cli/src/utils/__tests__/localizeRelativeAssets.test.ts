import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import {
  localizeRelativeAssets,
  localizeRelativeAssetsForContent,
  type RelativeAssetSettings,
} from '../localizeRelativeAssets';

const createSettings = (
  settings: RelativeAssetSettings
): RelativeAssetSettings => settings;

vi.mock('fs', () => ({
  promises: {
    readFile: vi.fn(),
    writeFile: vi.fn(),
  },
  existsSync: vi.fn(),
}));

vi.mock('../../formats/files/fileMapping.js', () => ({
  createFileMapping: vi.fn(),
}));

import { createFileMapping } from '../../formats/files/fileMapping.js';

describe('localizeRelativeAssets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rewrites relative image urls to absolute paths when source asset exists', async () => {
    const mockFileMapping = {
      es: {
        '/proj/demoIndex.mdx': '/proj/es/demoIndex.mdx',
      },
    };

    vi.mocked(createFileMapping).mockReturnValue(mockFileMapping);
    vi.mocked(fs.promises.readFile).mockResolvedValue(
      "<img src='whatsapp-clawd.jpg' />"
    );
    vi.mocked(fs.promises.writeFile).mockResolvedValue(undefined);
    vi.mocked(fs.existsSync).mockImplementation((p) => {
      if (p === '/proj/es/demoIndex.mdx') return true;
      if (p === '/proj/demoIndex.mdx') return true;
      if (p === '/proj/es/whatsapp-clawd.jpg') return false;
      if (p === '/proj/whatsapp-clawd.jpg') return true;
      return false;
    });

    const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue('/proj');

    const settings = createSettings({
      files: {
        placeholderPaths: { docs: '/docs' },
        resolvedPaths: {},
        transformPaths: {},
      },
      locales: ['en', 'es'],
    });

    await localizeRelativeAssets(settings, ['es']);

    expect(fs.promises.writeFile).toHaveBeenCalledTimes(1);
    const written = vi.mocked(fs.promises.writeFile).mock.calls[0][1] as string;
    expect(written).toContain('src="/whatsapp-clawd.jpg"');

    cwdSpy.mockRestore();
  });

  it('keeps escaped examples inside headings when rewriting an asset', () => {
    vi.mocked(fs.existsSync).mockImplementation(
      (p) => p === '/proj/picture.png'
    );
    const title = '## Using \\{#id\\} in **headings** [#custom]';
    const result = localizeRelativeAssetsForContent(
      title + '\n\n![image](picture.png)',
      '/proj/demo.mdx',
      '/proj/es/demo.mdx',
      '/proj',
      undefined
    );
    expect(result.content).toBe(title + '\n\n![image](/picture.png)');
  });

  it('does not rewrite if target-relative asset exists', () => {
    vi.mocked(fs.existsSync).mockImplementation((p) => {
      if (p === '/proj/es/whatsapp-clawd.jpg') return true;
      return false;
    });

    const result = localizeRelativeAssetsForContent(
      "<img src='whatsapp-clawd.jpg' />",
      '/proj/demoIndex.mdx',
      '/proj/es/demoIndex.mdx',
      '/proj',
      undefined
    );

    expect(result.hasChanges).toBe(false);
  });

  it('ignores absolute and remote urls', () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);

    const result = localizeRelativeAssetsForContent(
      "<img src='https://example.com/a.jpg' />\\n<img src='/a.jpg' />",
      '/proj/demoIndex.mdx',
      '/proj/es/demoIndex.mdx',
      '/proj',
      undefined
    );

    expect(result.hasChanges).toBe(false);
    expect(result.content).toContain('src="https://example.com/a.jpg"');
    expect(result.content).toContain('src="/a.jpg"');
  });

  it('does not rewrite markdown links', () => {
    vi.mocked(fs.existsSync).mockImplementation((p) => {
      if (p === '/proj/whatsapp-clawd.jpg') return true;
      return false;
    });

    const result = localizeRelativeAssetsForContent(
      '![img](whatsapp-clawd.jpg) and [doc](whatsapp-clawd.jpg)',
      '/proj/demoIndex.mdx',
      '/proj/es/demoIndex.mdx',
      '/proj',
      undefined
    );

    expect(result.hasChanges).toBe(true);
    expect(result.content).toContain('/whatsapp-clawd.jpg');
    expect(result.content).toContain('[doc](whatsapp-clawd.jpg)');
  });
});

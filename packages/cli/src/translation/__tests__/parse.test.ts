import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { createUpdates } from '../parse.js';
import { validateProject } from '../validate.js';
import { logger } from '../../console/logger.js';
import { createInlineUpdates } from '../../react/parse/createInlineUpdates.js';
import { createPythonInlineUpdates } from '../../python/parse/createPythonInlineUpdates.js';
import { Libraries } from '../../types/libraries.js';
import type {
  ResolvedGTParsingFlags,
  ParsingConfigOptions,
} from '../../types/parsing.js';
import type { TranslateFlags } from '../../types/index.js';

vi.mock('../../react/parse/createInlineUpdates.js', () => ({
  createInlineUpdates: vi.fn(),
}));

vi.mock('../../python/parse/createPythonInlineUpdates.js', () => ({
  createPythonInlineUpdates: vi.fn(),
}));

describe('createUpdates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects duplicate custom ids when entries have distinct hashes', async () => {
    vi.mocked(createInlineUpdates).mockResolvedValue({
      updates: [
        {
          dataFormat: 'ICU',
          source: 'Hello',
          metadata: { id: 'shared-id', hash: 'first-hash' },
        },
        {
          dataFormat: 'ICU',
          source: 'Goodbye',
          metadata: { id: 'shared-id', hash: 'second-hash' },
        },
      ],
      errors: [],
      warnings: [],
    });

    const result = await createUpdates(
      {} as TranslateFlags,
      [],
      undefined,
      Libraries.GT_REACT,
      false,
      {},
      {} as ParsingConfigOptions,
      undefined,
      undefined,
      undefined
    );

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('same id');
    expect(result.errors[0]).toContain('shared-id');
    expect(result.updates).toEqual([]);
  });

  it('allows duplicate custom ids when entries have matching hashes', async () => {
    vi.mocked(createInlineUpdates).mockResolvedValue({
      updates: [
        {
          dataFormat: 'ICU',
          source: 'Hello',
          metadata: { id: 'shared-id', hash: 'same-hash' },
        },
        {
          dataFormat: 'ICU',
          source: 'Hello',
          metadata: { id: 'shared-id', hash: 'same-hash' },
        },
      ],
      errors: [],
      warnings: [],
    });

    const result = await createUpdates(
      {} as TranslateFlags,
      [],
      undefined,
      Libraries.GT_REACT,
      false,
      {},
      {} as ParsingConfigOptions,
      undefined,
      undefined,
      undefined
    );

    expect(result.errors).toEqual([]);
    expect(result.updates).toHaveLength(2);
    expect(result.updates.map((update) => update.metadata.id)).toEqual([
      'shared-id',
      'shared-id',
    ]);
  });

  it.each([
    Libraries.GT_REACT,
    Libraries.GT_NEXT,
    Libraries.GT_REACT_NATIVE,
    Libraries.GT_TANSTACK_START,
    Libraries.GT_NODE,
  ])('preserves the historical %s extractor arguments', async (library) => {
    const patterns = ['src/entry.tsx'];
    const parsingFlags = {
      includeSourceCodeContext: true,
    } as ResolvedGTParsingFlags;
    const parsingOptions = {
      conditionNames: ['source', 'import'],
    } as ParsingConfigOptions;
    vi.mocked(createInlineUpdates).mockResolvedValue({
      updates: [],
      errors: [],
      warnings: [],
    });
    const skippedFiles: string[] = [];

    await createUpdates(
      {} as TranslateFlags,
      patterns,
      undefined,
      library,
      true,
      parsingFlags,
      parsingOptions,
      skippedFiles,
      undefined,
      undefined
    );

    expect(createInlineUpdates).toHaveBeenCalledOnce();
    expect(createInlineUpdates).toHaveBeenCalledWith(
      library,
      true,
      patterns,
      parsingFlags,
      parsingOptions,
      skippedFiles,
      // No extraction cache or source metadata collection.
      undefined,
      undefined
    );
    // The same list, so what the extractor adds reaches the caller.
    expect(vi.mocked(createInlineUpdates).mock.lastCall?.[5]).toBe(
      skippedFiles
    );
    expect(createPythonInlineUpdates).not.toHaveBeenCalled();
  });

  it.each([Libraries.GT_FLASK, Libraries.GT_FASTAPI])(
    'preserves the historical %s extractor arguments',
    async (library) => {
      const patterns = ['src/**/*.py'];
      vi.mocked(createPythonInlineUpdates).mockResolvedValue({
        updates: [],
        errors: [],
        warnings: [],
      });
      const skippedFiles: string[] = [];

      await createUpdates(
        {} as TranslateFlags,
        patterns,
        undefined,
        library,
        true,
        {},
        {} as ParsingConfigOptions,
        skippedFiles,
        undefined,
        undefined
      );

      expect(createPythonInlineUpdates).toHaveBeenCalledOnce();
      expect(createPythonInlineUpdates).toHaveBeenCalledWith(
        patterns,
        skippedFiles,
        undefined
      );
      expect(vi.mocked(createPythonInlineUpdates).mock.lastCall?.[1]).toBe(
        skippedFiles
      );
      expect(createInlineUpdates).not.toHaveBeenCalled();
    }
  );
});

describe('gt validate with file arguments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([Libraries.GT_FLASK, Libraries.GT_FASTAPI])(
    'reads the files of a %s project with the Python extractor',
    async (library) => {
      vi.mocked(createPythonInlineUpdates).mockImplementation(
        async (_patterns, skippedFiles) => {
          skippedFiles.push('app.py');
          return { updates: [], errors: [], warnings: [] };
        }
      );
      const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
        throw new Error('exit');
      });
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {});

      await expect(
        validateProject(
          {
            files: { gtJson: { parsingFlags: {} } },
            parsingOptions: {},
          } as Parameters<typeof validateProject>[0],
          library,
          ['app.py']
        )
      ).rejects.toThrow('exit');

      expect(createPythonInlineUpdates).toHaveBeenCalledWith(
        ['app.py'],
        expect.any(Array),
        undefined
      );
      expect(createInlineUpdates).not.toHaveBeenCalled();
      expect(exit).toHaveBeenCalledWith(1);
      expect(error.mock.calls.join('\n')).toContain(
        'app.py: File could not be parsed'
      );
    }
  );
});

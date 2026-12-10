import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createUpdates } from '../parse.js';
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
      {} as ParsingConfigOptions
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
      {} as ParsingConfigOptions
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
      skippedFiles
    );

    expect(createInlineUpdates).toHaveBeenCalledOnce();
    expect(createInlineUpdates).toHaveBeenCalledWith(
      library,
      true,
      patterns,
      parsingFlags,
      parsingOptions,
      skippedFiles,
      // No extraction cache without its options.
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
        skippedFiles
      );

      expect(createPythonInlineUpdates).toHaveBeenCalledOnce();
      expect(createPythonInlineUpdates).toHaveBeenCalledWith(
        patterns,
        skippedFiles
      );
      expect(vi.mocked(createPythonInlineUpdates).mock.lastCall?.at(-1)).toBe(
        skippedFiles
      );
      expect(createInlineUpdates).not.toHaveBeenCalled();
    }
  );
});

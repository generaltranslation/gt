import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  mergeGtJson,
  mergeGtLockJson,
  runMergeDriver,
} from '../mergeDrivers.js';

const json = (value: unknown) => JSON.stringify(value, null, 2);

describe('mergeGtJson', () => {
  it('merges disjoint root keys', () => {
    const result = mergeGtJson(
      json({ hello: 'Hello' }),
      json({ hello: 'Hello', bye: 'Bye' }),
      json({ hello: 'Hello', nav: 'Nav' })
    );

    expect(result).toEqual({
      ok: true,
      content: json({ hello: 'Hello', bye: 'Bye', nav: 'Nav' }) + '\n',
    });
  });

  it('preserves ours key order and appends theirs-only keys', () => {
    const result = mergeGtJson(
      json({ zebra: 'Zebra', apple: 'Apple' }),
      json({ zebra: 'Zebra', mango: 'Mango', apple: 'Apple' }),
      json({ zebra: 'Zebra', apple: 'Apple', banana: 'Banana' })
    );

    expect(result).toEqual({
      ok: true,
      content:
        json({
          zebra: 'Zebra',
          mango: 'Mango',
          apple: 'Apple',
          banana: 'Banana',
        }) + '\n',
    });
  });

  it('keeps one-sided changes', () => {
    const result = mergeGtJson(
      json({ hello: 'Hello' }),
      json({ hello: 'Hi' }),
      json({ hello: 'Hello' })
    );

    expect(result).toEqual({
      ok: true,
      content: json({ hello: 'Hi' }) + '\n',
    });
  });

  it('deletes keys changed on one side and unchanged on the other', () => {
    const result = mergeGtJson(
      json({ hello: 'Hello' }),
      json({}),
      json({ hello: 'Hello' })
    );

    expect(result).toEqual({
      ok: true,
      content: json({}) + '\n',
    });
  });

  it('conflicts when both sides change the same key differently', () => {
    const result = mergeGtJson(
      json({ hello: 'Hello' }),
      json({ hello: 'Hi' }),
      json({ hello: 'Hola' })
    );

    expect(result).toEqual({
      ok: false,
      reason: 'Conflicting GTJSON changes for key "hello"',
    });
  });

  it('conflicts when one side deletes and the other changes a key', () => {
    const result = mergeGtJson(
      json({ hello: 'Hello' }),
      json({}),
      json({ hello: 'Hola' })
    );

    expect(result).toEqual({
      ok: false,
      reason: 'Conflicting GTJSON changes for key "hello"',
    });
  });

  it('keeps matching changes from both sides', () => {
    const result = mergeGtJson(
      json({ hello: 'Hello' }),
      json({ hello: 'Hi' }),
      json({ hello: 'Hi' })
    );

    expect(result).toEqual({
      ok: true,
      content: json({ hello: 'Hi' }) + '\n',
    });
  });

  it('fails on malformed JSON', () => {
    const result = mergeGtJson(
      json({ hello: 'Hello' }),
      '{',
      json({ hello: 'Hello' })
    );

    expect(result).toEqual({
      ok: false,
      reason: 'Could not parse ours JSON',
    });
  });

  it('fails on non-object roots', () => {
    const result = mergeGtJson(
      json({ hello: 'Hello' }),
      json(['Hello']),
      json({ hello: 'Hello' })
    );

    expect(result).toEqual({
      ok: false,
      reason: 'ours JSON must be an object',
    });
  });
});

describe('mergeGtLockJson', () => {
  it('merges disjoint generated entries and preserves ours branchId', () => {
    const result = mergeGtLockJson(
      lock({ branchId: 'branch-main', entries: [] }),
      lock({
        branchId: 'branch-ours',
        entries: [entry('file-a', 'version-a', 'es')],
      }),
      lock({
        branchId: 'branch-theirs',
        entries: [entry('file-b', 'version-b', 'fr')],
      })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content)).toEqual({
      version: 2,
      branchId: 'branch-ours',
      entries: [
        entry('file-a', 'version-a', 'es'),
        entry('file-b', 'version-b', 'fr'),
      ],
    });
  });

  it('unions locale translations for the same file version', () => {
    const result = mergeGtLockJson(
      lock({
        // Both sides staged the same version (empty translations), then
        // each downloaded a different locale
        entries: [{ ...entry('file-a', 'version-a', 'es'), translations: {} }],
      }),
      lock({
        entries: [
          {
            ...entry('file-a', 'version-a', 'es'),
            translations: {
              es: { updatedAt: '2026-01-01T00:00:00.000Z' },
            },
          },
        ],
      }),
      lock({
        entries: [
          {
            ...entry('file-a', 'version-a', 'fr'),
            translations: {
              fr: { updatedAt: '2026-01-02T00:00:00.000Z' },
            },
          },
        ],
      })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content).entries[0].translations).toEqual({
      es: { updatedAt: '2026-01-01T00:00:00.000Z' },
      fr: { updatedAt: '2026-01-02T00:00:00.000Z' },
    });
  });

  it('chooses the newer generated entry when both sides changed versions', () => {
    const result = mergeGtLockJson(
      lock({
        entries: [entry('file-a', 'version-old', 'es')],
      }),
      lock({
        entries: [
          {
            ...entry('file-a', 'version-ours', 'es'),
            translations: {
              es: { updatedAt: '2026-01-01T00:00:00.000Z' },
            },
          },
        ],
      }),
      lock({
        entries: [
          {
            ...entry('file-a', 'version-theirs', 'es'),
            translations: {
              es: { updatedAt: '2026-01-02T00:00:00.000Z' },
            },
          },
        ],
      })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content).entries[0].versionId).toBe(
      'version-theirs'
    );
  });

  it('takes a one-sided version update', () => {
    const baseEntry = entry('file-a', 'version-old', 'es');
    const result = mergeGtLockJson(
      lock({
        entries: [baseEntry],
      }),
      lock({
        entries: [entry('file-a', 'version-new', 'es')],
      }),
      lock({
        entries: [baseEntry],
      })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content).entries[0].versionId).toBe('version-new');
  });

  it('keeps a fresh stage when the other side only downloaded', () => {
    const baseEntry = entry('file-a', 'version-a', 'es');
    const result = mergeGtLockJson(
      lock({ entries: [baseEntry] }),
      // Ours staged the file (staged flag added, translations untouched)
      lock({ entries: [{ ...baseEntry, staged: true }] }),
      // Theirs downloaded, bumping the translation timestamp
      lock({
        entries: [
          {
            ...baseEntry,
            translations: {
              es: { updatedAt: '2026-02-01T00:00:00.000Z' },
            },
          },
        ],
      })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content).entries[0]).toEqual({
      ...baseEntry,
      translations: {
        es: { updatedAt: '2026-02-01T00:00:00.000Z' },
      },
      staged: true,
    });
  });

  it('keeps a one-sided fileName change over the newer-timestamp side', () => {
    const baseEntry = entry('file-a', 'version-a', 'es');
    const result = mergeGtLockJson(
      lock({ entries: [{ ...baseEntry, fileName: 'src/old.json' }] }),
      lock({ entries: [{ ...baseEntry, fileName: 'src/new.json' }] }),
      lock({
        entries: [
          {
            ...baseEntry,
            fileName: 'src/old.json',
            translations: {
              es: { updatedAt: '2026-02-01T00:00:00.000Z' },
            },
          },
        ],
      })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content).entries[0].fileName).toBe('src/new.json');
  });

  it('falls back to the newer entry when both sides change staged', () => {
    const baseEntry = entry('file-a', 'version-a', 'es');
    const result = mergeGtLockJson(
      lock({ entries: [baseEntry] }),
      lock({ entries: [{ ...baseEntry, staged: true }] }),
      lock({
        entries: [
          {
            ...baseEntry,
            staged: false,
            translations: {
              es: { updatedAt: '2026-02-01T00:00:00.000Z' },
            },
          },
        ],
      })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content).entries[0].staged).toBe(false);
  });

  it('honors an entry deletion when the other side is unchanged', () => {
    const baseEntry = entry('file-a', 'version-a', 'es');
    const result = mergeGtLockJson(
      lock({ entries: [baseEntry] }),
      lock({ entries: [] }),
      lock({ entries: [baseEntry] })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content).entries).toEqual([]);
  });

  it('keeps a changed entry over a deletion', () => {
    const result = mergeGtLockJson(
      lock({ entries: [entry('file-a', 'version-old', 'es')] }),
      lock({ entries: [] }),
      lock({ entries: [entry('file-a', 'version-new', 'es')] })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content).entries).toEqual([
      entry('file-a', 'version-new', 'es'),
    ]);
  });

  it('honors a locale deletion when the other side is unchanged', () => {
    const baseEntry = {
      ...entry('file-a', 'version-a', 'es'),
      translations: {
        es: { updatedAt: '2026-01-01T00:00:00.000Z' },
        fr: { updatedAt: '2026-01-01T00:00:00.000Z' },
      },
    };
    const result = mergeGtLockJson(
      lock({ entries: [baseEntry] }),
      lock({ entries: [entry('file-a', 'version-a', 'es')] }),
      lock({ entries: [baseEntry] })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content).entries[0].translations).toEqual({
      es: { updatedAt: '2026-01-01T00:00:00.000Z' },
    });
  });

  it('writes output in the same key order as the lockfile writer', () => {
    const oursEntry = {
      translations: {
        es: { updatedAt: '2026-01-01T00:00:00.000Z' },
      },
      versionId: 'version-a',
      staged: true,
      fileName: 'src/a.json',
      fileId: 'file-a',
    };
    const result = mergeGtLockJson(
      lock(),
      json({ version: 2, branchId: 'branch-ours', entries: [oursEntry] }),
      lock()
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.content).toBe(
      json({
        version: 2,
        branchId: 'branch-ours',
        entries: [
          {
            fileId: 'file-a',
            versionId: 'version-a',
            translations: {
              es: { updatedAt: '2026-01-01T00:00:00.000Z' },
            },
            fileName: 'src/a.json',
            staged: true,
          },
        ],
      }) + '\n'
    );
  });

  it('fails on malformed JSON', () => {
    const result = mergeGtLockJson(lock(), '{', lock());

    expect(result).toEqual({
      ok: false,
      reason: 'Could not parse ours JSON',
    });
  });

  it('fails on unsupported lockfile versions', () => {
    const result = mergeGtLockJson(
      lock(),
      json({ version: 1, entries: {} }),
      lock()
    );

    expect(result).toEqual({
      ok: false,
      reason: 'ours gt-lock.json must use version 2',
    });
  });

  it('fails on unknown manual-looking fields', () => {
    const result = mergeGtLockJson(
      lock(),
      json({
        version: 2,
        branchId: 'branch-ours',
        entries: [
          {
            ...entry('file-a', 'version-a', 'es'),
            manualNote: 'keep this',
          },
        ],
      }),
      lock()
    );

    expect(result).toEqual({
      ok: false,
      reason: 'ours gt-lock.json entry contains unsupported fields',
    });
  });
});

describe('runMergeDriver', () => {
  let tempDir: string | null = null;

  afterEach(() => {
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  function writeMergeFiles(base: unknown, ours: unknown, theirs: unknown) {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-merge-'));
    const basePath = path.join(tempDir, 'base.json');
    const oursPath = path.join(tempDir, 'ours.json');
    const theirsPath = path.join(tempDir, 'theirs.json');
    fs.writeFileSync(basePath, json(base));
    fs.writeFileSync(oursPath, json(ours));
    fs.writeFileSync(theirsPath, json(theirs));
    return { basePath, oursPath, theirsPath };
  }

  it('writes the merged result to the ours path on success', () => {
    const { basePath, oursPath, theirsPath } = writeMergeFiles(
      { hello: 'Hello' },
      { hello: 'Hello', bye: 'Bye' },
      { hello: 'Hello', nav: 'Nav' }
    );

    const result = runMergeDriver('gtjson', basePath, oursPath, theirsPath);

    expect(result.ok).toBe(true);
    expect(fs.readFileSync(oursPath, 'utf8')).toBe(
      json({ hello: 'Hello', bye: 'Bye', nav: 'Nav' }) + '\n'
    );
  });

  it('leaves the ours file untouched on conflict', () => {
    const { basePath, oursPath, theirsPath } = writeMergeFiles(
      { hello: 'Hello' },
      { hello: 'Hi' },
      { hello: 'Hola' }
    );

    const result = runMergeDriver('gtjson', basePath, oursPath, theirsPath);

    expect(result).toEqual({
      ok: false,
      reason: 'Conflicting GTJSON changes for key "hello"',
    });
    expect(fs.readFileSync(oursPath, 'utf8')).toBe(json({ hello: 'Hi' }));
  });

  it('treats a missing base file as empty', () => {
    const { basePath, oursPath, theirsPath } = writeMergeFiles(
      {},
      { hello: 'Hello' },
      { nav: 'Nav' }
    );
    fs.rmSync(basePath);

    const result = runMergeDriver('gtjson', basePath, oursPath, theirsPath);

    expect(result.ok).toBe(true);
    expect(fs.readFileSync(oursPath, 'utf8')).toBe(
      json({ hello: 'Hello', nav: 'Nav' }) + '\n'
    );
  });
});

describe('mergeGtLockJson with paraglide-js usage context', () => {
  const context = (files: Record<string, string>, fingerprint = 'f1') => ({
    version: 1,
    fingerprint,
    files,
  });
  const withContext = (contextValue: unknown) =>
    json({
      version: 2,
      branchId: 'branch-main',
      entries: [],
      'paraglide-usage-context': contextValue,
    });

  it("keeps one side's whole section, never entries of both", () => {
    const base = context({ 'a.ts': 'a0', 'b.ts': 'b0' });
    const ours = context({ 'a.ts': 'a1', 'b.ts': 'b0' });
    const theirs = context({ 'a.ts': 'a0', 'b.ts': 'b2' });
    const merged = (sides: unknown[]) => {
      const result = mergeGtLockJson(
        withContext(sides[0]),
        withContext(sides[1]),
        withContext(sides[2])
      );
      return result.ok && JSON.parse(result.content)['paraglide-usage-context'];
    };

    // `a.ts`'s analysis may have read `b.ts` as ours has it: theirs is not mixed in.
    expect(merged([base, ours, theirs])).toEqual(ours);
    expect(merged([base, base, theirs])).toEqual(theirs);
  });

  it('keeps ours when the sides were written by different versions', () => {
    const ours = context({ 'a.ts': 'a1' }, 'f2');
    const result = mergeGtLockJson(
      withContext(context({})),
      withContext(ours),
      withContext(context({ 'b.ts': 'b1' }))
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content)['paraglide-usage-context']).toEqual(ours);
  });

  it('reads a section it cannot parse as none: it is only a cache', () => {
    const theirs = context({ 'b.ts': 'b1' });
    const result = mergeGtLockJson(
      lock(),
      withContext({ version: 1 }),
      withContext(theirs)
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.content)['paraglide-usage-context']).toEqual(
      theirs
    );
  });

  it('keeps a section only one side has, and adds none to a lock without it', () => {
    const only = context({ 'a.ts': 'a1' });
    const kept = mergeGtLockJson(lock(), withContext(only), lock());
    const none = mergeGtLockJson(lock(), lock(), lock());

    expect(
      kept.ok && JSON.parse(kept.content)['paraglide-usage-context']
    ).toEqual(only);
    expect(
      none.ok && 'paraglide-usage-context' in JSON.parse(none.content)
    ).toBe(false);
  });
});

describe('mergeGtLockJson with the extraction cache', () => {
  const section = (
    files: Record<string, unknown>,
    fingerprint = 'f1',
    sourceVersionId = 'v'
  ) => ({ version: 1, fingerprint, sourceVersionId, files });
  const merge = (base: unknown, ours: unknown, theirs: unknown) => {
    const withSection = (value: unknown) =>
      json({
        version: 2,
        branchId: 'branch-main',
        entries: [],
        ...(value !== undefined && { extractionCache: value }),
      });
    const result = mergeGtLockJson(
      withSection(base),
      withSection(ours),
      withSection(theirs)
    );
    return result.ok ? JSON.parse(result.content).extractionCache : result;
  };

  it("keeps each file's record unless both sides changed it differently", () => {
    const base = section({ a: 'a0', b: 'b0', c: 'c0', d: 'd0' });
    const ours = section(
      { a: 'a1', b: 'b0', c: 'c1', d: 'd1', e: 'e1' },
      'f1',
      'v1'
    );
    const theirs = section({ a: 'a0', b: 'b2', c: 'c2', d: 'd1' }, 'f1', 'v2');

    expect(merge(base, ours, theirs)).toEqual(
      section({ a: 'a1', b: 'b2', d: 'd1', e: 'e1' }, 'f1', 'v1')
    );
  });

  it.each([
    ['inputs', { fingerprint: 'f2' }],
    ['files', { fileSet: 's2' }],
    ['global declarations', { globals: 'g2' }],
  ])(
    'keeps only ours when the sides were extracted with different %s',
    (_name, change) => {
      const ours = { ...section({ a: 'a1' }), fileSet: 's1', ...change };
      const theirs = { ...section({ b: 'b1' }), fileSet: 's1' };
      expect(merge(section({}), ours, theirs)).toEqual(ours);
    }
  );

  it('keeps a section only one side has, and reads one it cannot parse as none', () => {
    const only = section({ a: 'a1' });
    expect(merge(undefined, undefined, only)).toEqual(only);
    expect(merge(undefined, { version: 1 }, only)).toEqual(only);
    expect(merge(undefined, undefined, undefined)).toBeUndefined();
  });
});

function lock({
  branchId = 'branch-main',
  entries = [],
}: {
  branchId?: string;
  entries?: unknown[];
} = {}) {
  return json({ version: 2, branchId, entries });
}

function entry(fileId: string, versionId: string, locale: string) {
  return {
    fileId,
    versionId,
    translations: {
      [locale]: {
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    },
  };
}

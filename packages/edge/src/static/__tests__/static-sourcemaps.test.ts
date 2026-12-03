import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import type { GTSpliceManifestInput } from '../../core/types';
import {
  createDatadogBeforeSend,
  createSentryBeforeSend,
  type DatadogEventLike,
  type SentryEventLike,
  normalizeStackTrace,
  sentryFrameIteratee,
  toEnglishChunkUrl,
} from '../../sourcemaps/sourcemaps';
import {
  formatStaticHeadersFile,
  materializeStatic,
  verifyBuildOutput,
} from '../static';
import { defineManifest } from '../../manifest/manifest';

const CHUNK_BODY =
  'globalThis.result = __gt.join("|");\n//# sourceMappingURL=app-abc123.js.map\n';
const LIVE_ID = 'AbCdEfGhIjKlMnOp';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

async function writeTree(root: string, files: Record<string, string>) {
  for (const [file, contents] of Object.entries(files)) {
    const target = path.join(root, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, contents);
  }
}

function reloadManifest(): GTSpliceManifestInput {
  return {
    version: 1,
    defaultLocale: 'en',
    locales: ['en', 'fr', 'es'],
    chunks: {
      '/assets/app-abc123.js': {
        locales: {
          fr: { hash: 'frhash01', headerFile: '/_gt-headers/fr/frhash01.json' },
          es: { hash: 'eshash01', headerFile: '/_gt-headers/es/eshash01.json' },
        },
      },
    },
    documents: {
      en: '/index.html',
      fr: '/_gt-headers/fr/index.html',
      es: '/_gt-headers/es/index.html',
    },
  };
}

async function createReloadFixture(
  manifest: GTSpliceManifestInput = reloadManifest()
): Promise<string> {
  const distDir = await mkdtemp(path.join(tmpdir(), 'gt-edge-static-'));
  tempDirs.push(distDir);
  await writeTree(distDir, {
    'assets/app-abc123.js': `const __gt=["Hello","Goodbye"];\n${CHUNK_BODY}`,
    '_gt-headers/fr/frhash01.json': '["Bonjour","Au revoir"]\n',
    '_gt-headers/es/eshash01.json': '["Hola","Adiós"];\n',
    '_gt-headers/fr/index.html': '<html lang="fr"></html>',
    '_gt-headers/es/index.html': '<html lang="es"></html>',
    '_gt-headers/manifest.json': JSON.stringify(manifest),
    'index.html': '<html lang="en"></html>',
  });
  return distDir;
}

function liveManifest(): GTSpliceManifestInput {
  return {
    version: 1,
    defaultLocale: 'en',
    locales: ['en', 'fr'],
    chunks: {
      '/assets/app-abc123.js': {
        id: LIVE_ID,
        slots: 2,
        locales: {
          en: { hash: 'enhash01', headerFile: '/_gt-headers/en/enhash01.json' },
          fr: { hash: 'frhash01', headerFile: '/_gt-headers/fr/frhash01.json' },
        },
      },
    },
    documents: { en: '/index.html' },
    liveSwitch: {},
  };
}

async function createLiveFixture(): Promise<string> {
  const distDir = await mkdtemp(path.join(tmpdir(), 'gt-edge-static-live-'));
  tempDirs.push(distDir);
  await writeTree(distDir, {
    'assets/app-abc123.js': `const __gt=__gtM("${LIVE_ID}","en",["Hello","Goodbye"]);\n${CHUNK_BODY}`,
    '_gt-headers/en/enhash01.json': '["Hello","Goodbye"]',
    '_gt-headers/fr/frhash01.json': '["Bonjour","Au revoir"]\n',
    '_gt-headers/manifest.json': JSON.stringify(liveManifest()),
    'index.html': '<html lang="en"></html>',
  });
  return distDir;
}

function runChunk(source: string, extra: Record<string, unknown> = {}) {
  const context = vm.createContext({ ...extra });
  vm.runInContext(source, context);
  return context as { result?: string; calls?: unknown[][] };
}

describe('materializeStatic', () => {
  it('writes executable localized chunks with identical lines after the header', async () => {
    const distDir = await createReloadFixture();
    const result = await materializeStatic({ distDir });

    expect(result.chunks.sort()).toEqual([
      '/_gt/es/eshash01/assets/app-abc123.js',
      '/_gt/fr/frhash01/assets/app-abc123.js',
    ]);
    const english = await readFile(
      path.join(distDir, 'assets/app-abc123.js'),
      'utf8'
    );
    const french = await readFile(
      path.join(distDir, '_gt/fr/frhash01/assets/app-abc123.js'),
      'utf8'
    );
    const spanish = await readFile(
      path.join(distDir, '_gt/es/eshash01/assets/app-abc123.js'),
      'utf8'
    );

    expect(runChunk(english).result).toBe('Hello|Goodbye');
    expect(runChunk(french).result).toBe('Bonjour|Au revoir');
    expect(runChunk(spanish).result).toBe('Hola|Adiós');
    expect(french.split('\n').slice(1)).toEqual(english.split('\n').slice(1));
    expect(french.split('\n')[0]).toBe('const __gt=["Bonjour","Au revoir"];');
  });

  it('removes the private headers directory and emits _headers', async () => {
    const distDir = await createReloadFixture();
    const result = await materializeStatic({ distDir });

    expect(result.deletedHeadersDir).toBe(true);
    expect(existsSync(path.join(distDir, '_gt-headers'))).toBe(false);
    expect(result.headersFile).toBe('/_headers');
    const headers = await readFile(path.join(distDir, '_headers'), 'utf8');
    expect(headers).toContain('/_gt/*\n');
    expect(headers).toContain(
      '  Cache-Control: public, max-age=31536000, immutable'
    );
    expect(headers).toContain('  X-Content-Type-Options: nosniff');
  });

  it('copies localized documents out of the headers directory', async () => {
    const distDir = await createReloadFixture();
    const result = await materializeStatic({ distDir });

    expect(result.documents.sort()).toEqual([
      '/es/index.html',
      '/fr/index.html',
    ]);
    expect(await readFile(path.join(distDir, 'fr/index.html'), 'utf8')).toBe(
      '<html lang="fr"></html>'
    );
    expect(await readFile(path.join(distDir, 'index.html'), 'utf8')).toBe(
      '<html lang="en"></html>'
    );
  });

  it('appends to an existing _headers file and replaces its own block on rerun', async () => {
    const distDir = await createReloadFixture();
    const userRules = '/static/*\n  Cache-Control: max-age=60\n';
    await writeFile(path.join(distDir, '_headers'), userRules);

    await materializeStatic({ distDir, deleteHeadersDir: false });
    await materializeStatic({ distDir, deleteHeadersDir: false });

    const headers = await readFile(path.join(distDir, '_headers'), 'utf8');
    expect(headers.startsWith(userRules)).toBe(true);
    expect(headers.match(/# gt-edge:start/g)).toHaveLength(1);
    expect(headers.match(/\/_gt\/\*/g)).toHaveLength(1);
    expect(existsSync(path.join(distDir, '_gt-headers'))).toBe(true);
  });

  it('honors the opt-outs', async () => {
    const distDir = await createReloadFixture();
    const result = await materializeStatic({
      distDir,
      copyDocuments: false,
      writeHeadersFile: false,
      deleteHeadersDir: false,
    });

    expect(result.documents).toEqual([]);
    expect(result.headersFile).toBeNull();
    expect(result.deletedHeadersDir).toBe(false);
    expect(existsSync(path.join(distDir, '_headers'))).toBe(false);
    expect(existsSync(path.join(distDir, 'fr/index.html'))).toBe(false);
    expect(existsSync(path.join(distDir, '_gt-headers/manifest.json'))).toBe(
      true
    );
  });

  it('accepts the manifest as an option', async () => {
    const distDir = await createReloadFixture();
    await rm(path.join(distDir, '_gt-headers/manifest.json'));
    const result = await materializeStatic({
      distDir,
      manifest: reloadManifest(),
    });
    expect(result.chunks).toHaveLength(2);
  });

  it('wraps live-switch chunks and writes per-chunk slot files', async () => {
    const distDir = await createLiveFixture();
    const result = await materializeStatic({ distDir });

    expect(result.chunks).toEqual(['/_gt/fr/frhash01/assets/app-abc123.js']);
    expect(result.slots.sort()).toEqual([
      `/_gt/slots/en/${LIVE_ID}.json`,
      `/_gt/slots/fr/${LIVE_ID}.json`,
    ]);
    expect(
      await readFile(path.join(distDir, `_gt/slots/fr/${LIVE_ID}.json`), 'utf8')
    ).toBe('["Bonjour","Au revoir"]');

    const french = await readFile(
      path.join(distDir, '_gt/fr/frhash01/assets/app-abc123.js'),
      'utf8'
    );
    const calls: unknown[][] = [];
    const context = runChunk(french, {
      calls,
      __gtM: (id: string, locale: string, slots: string[]) => {
        calls.push([id, locale]);
        return slots;
      },
    });
    expect(context.result).toBe('Bonjour|Au revoir');
    expect(calls).toEqual([[LIVE_ID, 'fr']]);

    const headers = await readFile(path.join(distDir, '_headers'), 'utf8');
    expect(headers).toContain('/_gt/fr/*\n');
    expect(headers).not.toContain('/_gt/*\n');
    expect(headers).toContain('/_gt/slots/*\n');
    expect(headers).toContain(
      '  Cache-Control: public, max-age=300, stale-while-revalidate=86400'
    );
  });

  it('fails loudly when a chunk has no header line', async () => {
    const distDir = await createReloadFixture();
    await writeFile(path.join(distDir, 'assets/app-abc123.js'), CHUNK_BODY);
    await expect(materializeStatic({ distDir })).rejects.toThrow();
  });

  it('fails loudly when a header file holds truncated JSON', async () => {
    const distDir = await createReloadFixture();
    await writeFile(
      path.join(distDir, '_gt-headers/fr/frhash01.json'),
      '["Bonjour"'
    );
    await expect(materializeStatic({ distDir })).rejects.toMatchObject({
      code: 'invalid-replacement',
    });
    expect(
      existsSync(path.join(distDir, '_gt/fr/frhash01/assets/app-abc123.js'))
    ).toBe(false);
  });

  it('copies the source map next to each localized chunk', async () => {
    const distDir = await createReloadFixture();
    const sourceMap = '{"version":3,"sources":["app.ts"],"mappings":";AAAA"}';
    await writeFile(path.join(distDir, 'assets/app-abc123.js.map'), sourceMap);
    const result = await materializeStatic({ distDir });

    expect(result.sourceMaps.sort()).toEqual([
      '/_gt/es/eshash01/assets/app-abc123.js.map',
      '/_gt/fr/frhash01/assets/app-abc123.js.map',
    ]);
    const french = await readFile(
      path.join(distDir, '_gt/fr/frhash01/assets/app-abc123.js'),
      'utf8'
    );
    expect(french).toContain('//# sourceMappingURL=app-abc123.js.map');
    expect(
      JSON.parse(
        await readFile(
          path.join(distDir, '_gt/fr/frhash01/assets/app-abc123.js.map'),
          'utf8'
        )
      )
    ).toEqual({
      version: 3,
      sources: ['../../../../assets/app.ts'],
      mappings: ';AAAA',
    });
  });

  it.each([
    [
      'relative sources',
      { sources: ['../src/app.ts', 'webpack://app/src/b.ts', '/src/c.ts'] },
      [
        'https://example.com/src/app.ts',
        'webpack://app/src/b.ts',
        'https://example.com/src/c.ts',
      ],
    ],
    [
      'a relative sourceRoot',
      { sourceRoot: '../src/', sources: ['app.ts'] },
      ['https://example.com/src/app.ts'],
    ],
    [
      'an absolute sourceRoot',
      { sourceRoot: 'https://cdn.example/src/', sources: ['app.ts'] },
      ['https://cdn.example/src/app.ts'],
    ],
  ])(
    'keeps %s resolving to the original sources from the localized map',
    async (_label, fields, expected) => {
      const distDir = await createReloadFixture();
      await writeFile(
        path.join(distDir, 'assets/app-abc123.js.map'),
        JSON.stringify({ version: 3, mappings: ';AAAA', ...fields })
      );
      await materializeStatic({ distDir });

      const emittedPath = '/_gt/fr/frhash01/assets/app-abc123.js.map';
      const emitted = JSON.parse(
        await readFile(path.join(distDir, emittedPath), 'utf8')
      ) as { sources: string[]; sourceRoot?: string };
      const mapUrl = new URL(emittedPath, 'https://example.com');
      expect(
        emitted.sources.map(
          (source) => new URL((emitted.sourceRoot ?? '') + source, mapUrl).href
        )
      ).toEqual(expected);
    }
  );

  it.each([
    [
      'leading ".." above the site root',
      { sources: ['../../src/app.ts'] },
      { sources: ['../../../../../src/app.ts'] },
    ],
    [
      'non-ASCII and space characters with a query and hash',
      { sources: ['../src/Über file.ts?v=1#L2', './a b/ü.ts'] },
      {
        sources: [
          '../../../../src/Über file.ts?v=1#L2',
          '../../../../assets/a b/ü.ts',
        ],
      },
    ],
    [
      'a relative sourceRoot above the site root',
      { sourceRoot: '../../src/', sources: ['Über.ts'] },
      { sourceRoot: '../../../../../src/', sources: ['Über.ts'] },
    ],
    [
      'scheme, protocol-relative and root-relative URLs',
      {
        sources: [
          'webpack://app/./src/a.ts',
          'https://cdn.example/b.ts',
          '//cdn.example/c.ts',
          '/src/d.ts',
        ],
      },
      {
        sources: [
          'webpack://app/./src/a.ts',
          'https://cdn.example/b.ts',
          '//cdn.example/c.ts',
          '/src/d.ts',
        ],
      },
    ],
  ])(
    'rebases %s without changing its spelling',
    async (_label, fields, expected) => {
      const distDir = await createReloadFixture();
      await writeFile(
        path.join(distDir, 'assets/app-abc123.js.map'),
        JSON.stringify({ version: 3, mappings: ';AAAA', ...fields })
      );
      await materializeStatic({ distDir });
      expect(
        JSON.parse(
          await readFile(
            path.join(distDir, '_gt/fr/frhash01/assets/app-abc123.js.map'),
            'utf8'
          )
        )
      ).toEqual({ version: 3, mappings: ';AAAA', ...expected });
    }
  );

  it('keeps ".." sources resolving to the same file under a subpath deployment', async () => {
    const distDir = await createReloadFixture();
    await writeFile(
      path.join(distDir, 'assets/app-abc123.js.map'),
      JSON.stringify({
        version: 3,
        mappings: ';AAAA',
        sources: ['../../src/app.ts'],
      })
    );
    await materializeStatic({ distDir });
    const emitted = JSON.parse(
      await readFile(
        path.join(distDir, '_gt/fr/frhash01/assets/app-abc123.js.map'),
        'utf8'
      )
    ) as { sources: string[] };
    const site = 'https://example.com/tools';
    expect(
      new URL(
        emitted.sources[0]!,
        `${site}/_gt/fr/frhash01/assets/app-abc123.js.map`
      ).pathname
    ).toBe(
      new URL('../../src/app.ts', `${site}/assets/app-abc123.js.map`).pathname
    );
    expect(emitted.sources[0]).toBe('../../../../../src/app.ts');
  });

  it('copies an unparsable source map unchanged', async () => {
    const distDir = await createReloadFixture();
    const sourceMap = ')]}\'\n{"version":3}';
    await writeFile(path.join(distDir, 'assets/app-abc123.js.map'), sourceMap);
    await materializeStatic({ distDir });
    expect(
      await readFile(
        path.join(distDir, '_gt/fr/frhash01/assets/app-abc123.js.map'),
        'utf8'
      )
    ).toBe(sourceMap);
  });

  it('emits no source maps when the build has none', async () => {
    const result = await materializeStatic({
      distDir: await createReloadFixture(),
    });
    expect(result.sourceMaps).toEqual([]);
  });

  it('copies and rebases optional source maps for passthrough chunks', async () => {
    const distDir = await createReloadFixture({
      ...reloadManifest(),
      passthroughChunks: ['/assets/vendor-def456.js'],
    });
    await writeTree(distDir, {
      'assets/vendor-def456.js':
        'export const v = 1;\n//# sourceMappingURL=vendor-def456.js.map\n',
      'assets/vendor-def456.js.map': JSON.stringify({
        version: 3,
        mappings: 'AAAA',
        sources: ['../src/vendor.ts'],
      }),
    });
    const result = await materializeStatic({ distDir });
    expect(result.sourceMaps).toEqual([
      '/_gt/fr/frhash01/assets/vendor-def456.js.map',
      '/_gt/es/eshash01/assets/vendor-def456.js.map',
    ]);
    const rebased = JSON.parse(
      await readFile(
        path.join(distDir, '_gt/fr/frhash01/assets/vendor-def456.js.map'),
        'utf8'
      )
    ) as { sources: string[] };
    expect(rebased.sources).toEqual(['../../../../src/vendor.ts']);
  });

  it('warns when a locale mixes per-chunk hashes that break relative imports', async () => {
    const manifest = reloadManifest();
    manifest.chunks['/assets/vendor-def456.js'] = {
      locales: {
        fr: { hash: 'frhash02', headerFile: '/_gt-headers/fr/frhash02.json' },
        es: { hash: 'eshash01', headerFile: '/_gt-headers/es/eshash01.json' },
      },
    };
    const distDir = await createReloadFixture(manifest);
    await writeTree(distDir, {
      'assets/vendor-def456.js': `const __gt=["Hello","Goodbye"];\n${CHUNK_BODY}`,
      '_gt-headers/fr/frhash02.json': '["Salut","Ciao"]',
    });
    const warnings: unknown[] = [];
    await materializeStatic({
      distDir,
      onWarning: (warning) => warnings.push(warning),
    });
    expect(warnings).toEqual([
      expect.objectContaining({
        code: 'mixed-locale-hashes',
        locale: 'fr',
        message: expect.stringContaining('uniform hash per locale'),
      }),
    ]);
  });
});

describe('formatStaticHeadersFile', () => {
  it('formats immutable rules for the chunk prefix', () => {
    const manifest = defineManifest({
      ...reloadManifest(),
      chunkPrefix: '/i18n',
    });
    expect(formatStaticHeadersFile(manifest)).toBe(
      [
        '# gt-edge:start',
        '/i18n/*',
        '  Cache-Control: public, max-age=31536000, immutable',
        '  X-Content-Type-Options: nosniff',
        '# gt-edge:end',
        '',
      ].join('\n')
    );
  });
});

describe('verifyBuildOutput', () => {
  it('accepts a valid reload-only build', async () => {
    const distDir = await createReloadFixture();
    const result = await verifyBuildOutput({ distDir });
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.manifest?.defaultLocale).toBe('en');
  });

  it('accepts a valid live-switch build', async () => {
    const distDir = await createLiveFixture();
    const result = await verifyBuildOutput({ distDir });
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('reports every issue at once', async () => {
    const distDir = await createReloadFixture({
      ...reloadManifest(),
      chunks: {
        ...reloadManifest().chunks,
        '/assets/missing.js': {
          locales: {
            fr: {
              hash: 'frhash02',
              headerFile: '/_gt-headers/fr/frhash02.json',
            },
          },
        },
        '/assets/no-header.js': {
          locales: {
            fr: {
              hash: 'frhash03',
              headerFile: '/_gt-headers/fr/frhash03.json',
            },
          },
        },
      },
    });
    await writeTree(distDir, {
      '_gt-headers/fr/frhash01.json': '["Bonjour"]',
      'assets/no-header.js': CHUNK_BODY,
    });
    await rm(path.join(distDir, '_gt-headers/es/eshash01.json'));
    await rm(path.join(distDir, '_gt-headers/fr/index.html'));

    const result = await verifyBuildOutput({ distDir });
    expect(result.ok).toBe(false);
    expect(
      result.issues.map((issue) => [issue.code, issue.path]).sort()
    ).toEqual(
      [
        ['missing-chunk', '/assets/missing.js'],
        ['missing-document', '/_gt-headers/fr/index.html'],
        ['missing-header', '/assets/no-header.js'],
        ['missing-header-file', '/_gt-headers/es/eshash01.json'],
        ['slot-count-mismatch', '/_gt-headers/fr/frhash01.json'],
      ].sort()
    );
  });

  it('rejects multi-line and non-array header files', async () => {
    const distDir = await createReloadFixture();
    await writeTree(distDir, {
      '_gt-headers/fr/frhash01.json': '[\n"Bonjour","Au revoir"]',
      '_gt-headers/es/eshash01.json': '{"a":1}',
    });
    const result = await verifyBuildOutput({ distDir });
    expect(result.issues.map((issue) => issue.code)).toEqual([
      'invalid-header-file',
      'invalid-header-file',
    ]);
  });

  it('checks live ids and slot counts', async () => {
    const distDir = await createLiveFixture();
    await writeTree(distDir, {
      'assets/app-abc123.js': `const __gt=__gtM("WrongIdWrongId00","en",["Hello"]);\n${CHUNK_BODY}`,
    });
    const result = await verifyBuildOutput({ distDir });
    const codes = result.issues.map((issue) => issue.code);
    expect(codes).toContain('live-id-mismatch');
    expect(codes).toContain('slot-count-mismatch');
  });

  it('reports a live build whose chunk header is not a live call', async () => {
    const distDir = await createLiveFixture();
    await writeTree(distDir, {
      'assets/app-abc123.js': `const __gt=["Hello","Goodbye"];\n${CHUNK_BODY}`,
    });
    const result = await verifyBuildOutput({ distDir });
    expect(result.issues.map((issue) => issue.code)).toEqual([
      'live-id-mismatch',
    ]);
  });

  it('reports a missing or invalid manifest', async () => {
    const distDir = await createReloadFixture();
    await writeFile(
      path.join(distDir, '_gt-headers/manifest.json'),
      JSON.stringify({ ...reloadManifest(), version: 2 })
    );
    const invalid = await verifyBuildOutput({ distDir });
    expect(invalid.ok).toBe(false);
    expect(invalid.manifest).toBeNull();
    expect(invalid.issues[0]?.code).toBe('invalid-manifest');

    await rm(path.join(distDir, '_gt-headers/manifest.json'));
    const missing = await verifyBuildOutput({ distDir });
    expect(missing.issues[0]?.code).toBe('invalid-manifest');
  });

  it('throws with every issue when throwOnError is set', async () => {
    const distDir = await createReloadFixture();
    await rm(path.join(distDir, '_gt-headers/es/eshash01.json'));
    await writeFile(path.join(distDir, '_gt-headers/fr/frhash01.json'), '[1]');
    await expect(
      verifyBuildOutput({ distDir, throwOnError: true })
    ).rejects.toThrow(
      /2 issues[\s\S]*eshash01\.json[\s\S]*frhash01\.json|2 issues[\s\S]*frhash01\.json[\s\S]*eshash01\.json/
    );
  });
});

describe('toEnglishChunkUrl', () => {
  it('strips the localized segment from absolute URLs', () => {
    expect(
      toEnglishChunkUrl(
        'https://cdn.example.com/_gt/fr-CA/abc12345/assets/app.js'
      )
    ).toBe('https://cdn.example.com/assets/app.js');
  });

  it('strips the localized segment from root-relative paths', () => {
    expect(toEnglishChunkUrl('/_gt/fr-CA/abc12345/assets/app.js')).toBe(
      '/assets/app.js'
    );
  });

  it('preserves query, hash and line:column suffixes', () => {
    expect(
      toEnglishChunkUrl(
        'https://cdn.example.com/_gt/fr/abc12345/assets/app.js?v=1#frag'
      )
    ).toBe('https://cdn.example.com/assets/app.js?v=1#frag');
    expect(
      toEnglishChunkUrl('http://localhost:5173/_gt/es/abc12345/a.js:1:2048')
    ).toBe('http://localhost:5173/a.js:1:2048');
  });

  it('leaves unrelated URLs untouched', () => {
    for (const url of [
      'https://cdn.example.com/assets/app.js',
      'https://cdn.example.com/static/_gt/fr/abc12345/assets/app.js',
      '/_gt/fr/short/assets/app.js',
      '/_gt/not_a_locale/abc12345/assets/app.js',
      '/_gt/slots/fr/AbCdEfGhIjKlMnOp.json',
      '/_gt-headers/fr/abc12345.json',
    ]) {
      expect(toEnglishChunkUrl(url)).toBe(url);
    }
  });

  it('supports a custom chunk prefix', () => {
    expect(
      toEnglishChunkUrl('https://x.test/i18n/v2/de/abc12345/app.js', {
        chunkPrefix: '/i18n/v2',
      })
    ).toBe('https://x.test/app.js');
    expect(
      toEnglishChunkUrl('/_gt/de/abc12345/app.js', { chunkPrefix: '/i18n' })
    ).toBe('/_gt/de/abc12345/app.js');
  });
});

describe('normalizeStackTrace', () => {
  it('normalizes Chrome and Firefox stack frames', () => {
    const stack = [
      'TypeError: boom',
      '    at render (https://cdn.example.com/_gt/fr-CA/abc12345/assets/app.js:1:120)',
      '    at https://cdn.example.com/_gt/fr-CA/abc12345/assets/vendor.js:3:9',
      '    at load (/_gt/fr-CA/abc12345/assets/lazy.js:2:4)',
      'render@https://cdn.example.com/_gt/de/abc12345/assets/app.js:1:120',
      '    at native (https://cdn.example.com/assets/plain.js:1:1)',
    ].join('\n');
    expect(normalizeStackTrace(stack)).toBe(
      [
        'TypeError: boom',
        '    at render (https://cdn.example.com/assets/app.js:1:120)',
        '    at https://cdn.example.com/assets/vendor.js:3:9',
        '    at load (/assets/lazy.js:2:4)',
        'render@https://cdn.example.com/assets/app.js:1:120',
        '    at native (https://cdn.example.com/assets/plain.js:1:1)',
      ].join('\n')
    );
  });

  it('scans a long run of scheme characters in linear time', () => {
    const text = `${'a'.repeat(200_000)} https://cdn.example.com/_gt/fr/abc12345/assets/app.js`;
    const startedAt = performance.now();
    expect(normalizeStackTrace(text)).toBe(
      `${'a'.repeat(200_000)} https://cdn.example.com/assets/app.js`
    );
    expect(performance.now() - startedAt).toBeLessThan(1000);
  });
});

describe('Sentry integration', () => {
  it('normalizes a single frame without touching other fields', () => {
    const iteratee = sentryFrameIteratee();
    const frame = {
      filename: '/_gt/fr/abc12345/assets/app.js',
      abs_path: 'https://cdn.example.com/_gt/fr/abc12345/assets/app.js',
      lineno: 1,
      colno: 42,
      in_app: true,
    };
    expect(iteratee(frame)).toEqual({
      filename: '/assets/app.js',
      abs_path: 'https://cdn.example.com/assets/app.js',
      lineno: 1,
      colno: 42,
      in_app: true,
    });
    const untouched = { filename: '/assets/app.js', lineno: 3 };
    expect(iteratee(untouched)).toBe(untouched);
  });

  it('normalizes exception and thread frames without mutating the event', () => {
    const beforeSend = createSentryBeforeSend();
    const event = {
      event_id: 'abc',
      tags: { locale: 'fr' },
      exception: {
        values: [
          {
            type: 'TypeError',
            value: 'boom',
            stacktrace: {
              frames: [
                {
                  filename:
                    'https://cdn.example.com/_gt/fr/abc12345/assets/app.js',
                  abs_path:
                    'https://cdn.example.com/_gt/fr/abc12345/assets/app.js',
                  function: 'render',
                },
                { filename: 'https://cdn.example.com/assets/vendor.js' },
              ],
            },
          },
        ],
      },
      threads: {
        values: [
          {
            id: 1,
            stacktrace: {
              frames: [{ abs_path: '/_gt/es/abc12345/assets/worker.js' }],
            },
          },
        ],
      },
    };
    const snapshot = structuredClone(event);
    const result = beforeSend(event);

    expect(event).toEqual(snapshot);
    expect(result.event_id).toBe('abc');
    expect(result.tags).toBe(event.tags);
    const frames = result.exception.values[0].stacktrace.frames;
    expect(frames[0]).toEqual({
      filename: 'https://cdn.example.com/assets/app.js',
      abs_path: 'https://cdn.example.com/assets/app.js',
      function: 'render',
    });
    expect(frames[1]).toBe(event.exception.values[0].stacktrace.frames[1]);
    expect(result.exception.values[0].type).toBe('TypeError');
    expect(result.threads.values[0].stacktrace.frames[0].abs_path).toBe(
      '/assets/worker.js'
    );
    expect(result.threads.values[0].id).toBe(1);
  });

  it('returns events without localized frames unchanged', () => {
    const beforeSend = createSentryBeforeSend();
    const event: SentryEventLike & { message: string } = {
      message: 'hello',
    };
    expect(beforeSend(event)).toBe(event);
  });
});

describe('Datadog integration', () => {
  it('normalizes error.stack and error.resource.url in place and keeps the event', () => {
    const beforeSend = createDatadogBeforeSend({ chunkPrefix: '/_gt' });
    const event = {
      type: 'error',
      error: {
        message: 'boom',
        stack:
          'Error: boom\n    at f (https://cdn.example.com/_gt/ja/abc12345/assets/app.js:1:5)',
        resource: {
          url: 'https://cdn.example.com/_gt/ja/abc12345/assets/app.js',
          method: 'GET',
        },
      },
    };
    const { error } = event;

    expect(beforeSend(event)).toBe(true);
    expect(event.error).toBe(error);
    expect(event).toEqual({
      type: 'error',
      error: {
        message: 'boom',
        stack:
          'Error: boom\n    at f (https://cdn.example.com/assets/app.js:1:5)',
        resource: {
          url: 'https://cdn.example.com/assets/app.js',
          method: 'GET',
        },
      },
    });
  });

  it('sends unrelated events untouched', () => {
    const beforeSend = createDatadogBeforeSend();
    const event: DatadogEventLike & { type: string } = { type: 'view' };
    expect(beforeSend(event)).toBe(true);
    expect(event).toEqual({ type: 'view' });
  });

  it('assigns to a beforeSend over a union of events without an error field', () => {
    type RumLikeEvent =
      | { type: 'action'; action: { id: string } }
      | {
          type: 'error';
          error: { stack?: string; resource?: { url?: string } };
        };
    const beforeSend: (event: RumLikeEvent) => boolean =
      createDatadogBeforeSend();
    const action: RumLikeEvent = { type: 'action', action: { id: 'a1' } };
    const error: RumLikeEvent = {
      type: 'error',
      error: { stack: 'at /_gt/fr/abc12345/assets/app.js:1:1' },
    };
    expect(beforeSend(action)).toBe(true);
    expect(beforeSend(error)).toBe(true);
    expect(action).toEqual({ type: 'action', action: { id: 'a1' } });
    expect(error.error.stack).toBe('at /assets/app.js:1:1');
  });

  it.each([null, 'error', { error: null }, { error: { stack: 42 } }])(
    'sends a non-error event shape %j untouched',
    (event) => {
      const snapshot = structuredClone(event);
      expect(createDatadogBeforeSend()(event)).toBe(true);
      expect(event).toEqual(snapshot);
    }
  );
});

import { describe, expect, it } from 'vitest';
import {
  encodePathSegments,
  GTSpliceError,
  isDocumentNavigation,
  isUnderPrefix,
  matchChunkRequest,
  matchSwitchRequest,
  parseSlotArray,
  spliceChunk,
  validateRawPathTarget,
} from '../../index.js';
import { defineManifest } from '../../manifest/manifest.js';

const manifest = defineManifest({
  defaultLocale: 'en',
  locales: ['en', 'es', 'fr'],
  liveSwitch: { maxBatch: 2 },
  chunks: {
    '/assets/app.js': {
      id: 'app',
      slots: 2,
      locales: {
        en: { hash: 'en111111', headerFile: '/_gt/headers/en/app.json' },
        es: { hash: 'es222222', headerFile: '/_gt/headers/es/app.json' },
      },
    },
    '/assets/my file.js': {
      id: 'spaced',
      slots: 1,
      locales: {
        es: { hash: 'sp333333', headerFile: '/_gt/headers/es/spaced.json' },
      },
    },
    '/assets/raw%20key.js': {
      id: 'rawkey',
      slots: 1,
      locales: {
        es: { hash: 'rk444444', headerFile: '/_gt/headers/es/rawkey.json' },
      },
    },
    '/assets/extra.js': {
      id: 'extra',
      slots: 1,
      locales: {
        en: { hash: 'ex555555', headerFile: '/_gt/headers/en/extra.json' },
      },
    },
  },
});

describe('spliceChunk & parseSlotArray', () => {
  it('splices plain const __gt=[...] declarations', () => {
    const src = 'const __gt=["Hello","World"];\nexport const a=__gt[0];';
    const out = spliceChunk(src, '["Hola","Mundo"]', { expectedSlots: 2 });
    expect(out).toBe('const __gt=["Hola","Mundo"];\nexport const a=__gt[0];');
  });

  it('splices live-switch wrapped const __gt=__gtM("id",[...]) declarations', () => {
    const src =
      '/* banner */\n"use strict";\nconst __gt=__gtM("app",["Hello","World"]);\nconsole.log(__gt[1]);';
    const out = spliceChunk(src, '["Hola","Mundo"]', { expectedSlots: 2 });
    expect(out).toBe(
      '/* banner */\n"use strict";\nconst __gt=__gtM("app",["Hola","Mundo"]);\nconsole.log(__gt[1]);'
    );
  });

  it('ignores fake declarations inside comments, strings, templates, and property names', () => {
    const src = [
      '// const __gt=["fake1"];',
      '/* const __gt=__gtM("x",["fake2"]); */',
      'const a = "const __gt=[\\"fake3\\"];";',
      'const b = `prefix ${"const __gt=[1]"} const __gt=[2]`;',
      'const notconst __gt=["fake4"];',
      'const __gt = __gtM( "app" , [ "A\\"];[\\"B", "C" ] ) ; console.log(1);',
    ].join('\n');
    const out = spliceChunk(src, '["X","Y"]', { expectedSlots: 2 });
    expect(out).toContain(
      'const __gt = __gtM( "app" , ["X","Y"] ) ; console.log(1);'
    );
    expect(out).toContain('// const __gt=["fake1"];');
    expect(out).toContain('const a = "const __gt=[\\"fake3\\"];";');
  });

  it('ignores fake declarations inside regex literals without misreading division', () => {
    const src = [
      'const r=/const __gt=[0]/;',
      'const r2=/\\/const __gt=[1]\\//gi;',
      'const r3=/[/]const __gt=[2]/;',
      'const ratio = a / b; const other = c / d;',
      'const n = {} / 2;',
      'function f(x){ if (x) /const __gt=[3]/.test(x); return /const __gt=[4]/; }',
      'const t = `${/const __gt=[5]/}`;',
      'const __gt=["Hello"];',
      'const tail=/x/;',
    ].join('\n');
    const out = spliceChunk(src, '["Hola"]', { expectedSlots: 1 });
    expect(out).toContain('const r=/const __gt=[0]/;');
    expect(out).toContain('const r3=/[/]const __gt=[2]/;');
    expect(out).toContain('const __gt=["Hola"];');

    expect(
      spliceChunk(
        'const n = {} / 2; const __gt=["Hello"]; const r=/x/;',
        '["Hola"]',
        { expectedSlots: 1 }
      )
    ).toBe('const n = {} / 2; const __gt=["Hola"]; const r=/x/;');

    expect(
      spliceChunk(
        'if (a) { b(); } /const __gt=[9]/.test(a); const __gt=["Hello"];',
        '["Hola"]',
        { expectedSlots: 1 }
      )
    ).toBe('if (a) { b(); } /const __gt=[9]/.test(a); const __gt=["Hola"];');
  });

  it('handles Uint8Array input, nested slot objects, and escapes U+2028/U+2029', () => {
    const bytes = new TextEncoder().encode('const __gt=[{"a":[1]}];');
    const out = spliceChunk(bytes, '[{"a":"line\u2028sep\u2029end"}]', {
      expectedSlots: 1,
    });
    expect(out).toBe('const __gt=[{"a":"line\\u2028sep\\u2029end"}];');
  });

  it('rejects invalid replacements, __proto__ pollution, and slot count mismatches', () => {
    expect(() => parseSlotArray('')).toThrowError(GTSpliceError);
    expect(() => parseSlotArray('{not json')).toThrowError(GTSpliceError);
    expect(() => parseSlotArray('{"a":1}')).toThrowError(GTSpliceError);
    expect(() =>
      parseSlotArray('[{"__proto__":{"polluted":true}}]')
    ).toThrowError(GTSpliceError);
    try {
      spliceChunk('const __gt=["a"];', '["x","y"]', { expectedSlots: 1 });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(GTSpliceError);
      expect((error as GTSpliceError).code).toBe('slot-count-mismatch');
    }
  });

  it('rejects missing, malformed, or oversized headers with typed error codes', () => {
    const getCode = (fn: () => void) => {
      try {
        fn();
        return null;
      } catch (error) {
        return error instanceof GTSpliceError ? error.code : null;
      }
    };
    expect(getCode(() => spliceChunk('export const x = 1;', '[]'))).toBe(
      'missing-header'
    );
    expect(getCode(() => spliceChunk('const __gt=123;', '[]'))).toBe(
      'malformed-header'
    );
    expect(
      getCode(() => spliceChunk('const __gt=__gtM("id",["unclosed");', '[]'))
    ).toBe('malformed-header');
    expect(
      getCode(() =>
        spliceChunk('const __gt=["aaaaaaaaaa"];', '["b"]', {
          maxHeaderBytes: 12,
        })
      )
    ).toBe('header-too-large');
  });
});

describe('routing helpers', () => {
  it('encodes path segments without colliding percent-encodings', () => {
    expect(encodePathSegments('/assets/my file.js')).toBe(
      '/assets/my%20file.js'
    );
    expect(encodePathSegments('/a/b')).not.toBe(encodePathSegments('/a%2Fb'));
  });

  it('validates raw path targets and detects lenient prefix matches', () => {
    expect(validateRawPathTarget('/_gt/es/es222222/assets/app.js').ok).toBe(
      true
    );
    expect(validateRawPathTarget('/_gt/es/../../secret').ok).toBe(false);
    expect(validateRawPathTarget('/_gt/es/%2e%2e/secret').ok).toBe(false);
    expect(validateRawPathTarget('/_gt/es/a%2fb.js').ok).toBe(false);
    expect(validateRawPathTarget('/_gt/es/a%5cb.js').ok).toBe(false);
    expect(validateRawPathTarget('/_gt/es/a%00.js').ok).toBe(false);
    expect(validateRawPathTarget('/_gt/es/%ZZ.js').ok).toBe(false);
    expect(validateRawPathTarget('/_gt/es//app.js').ok).toBe(false);
    expect(validateRawPathTarget('/_gt/es/\x01app.js').ok).toBe(false);

    expect(isUnderPrefix('/_gt/headers/manifest.json', '/_gt/headers')).toBe(
      true
    );
    expect(isUnderPrefix('/_GT/HEADERS./manifest.json', '/_gt/headers')).toBe(
      true
    );
    expect(isUnderPrefix('/foo/..%5c_gt/headers/a.json', '/_gt/headers')).toBe(
      true
    );
    expect(isUnderPrefix('/_gt/%2568eaders/a.json', '/_gt/headers')).toBe(true);
    expect(isUnderPrefix('/_gt/headers;v=1/a.json', '/_gt/headers')).toBe(true);
    expect(
      isUnderPrefix('/_gt/es/es222222/assets/app.js', '/_gt/headers')
    ).toBe(false);
  });

  it('matches chunks, percent-encoded filenames, and stale-hash redirects', () => {
    const hit = matchChunkRequest(manifest, '/_gt/es/es222222/assets/app.js');
    expect(hit.kind).toBe('chunk');
    if (hit.kind === 'chunk') {
      expect(hit.file).toBe('/assets/app.js');
      expect(hit.entry.headerFile).toBe('/_gt/headers/es/app.json');
    }

    const decodedStale = matchChunkRequest(
      manifest,
      '/_gt/es/old11111/assets/my%20file.js'
    );
    expect(decodedStale).toMatchObject({
      kind: 'stale-hash',
      canonicalUrl: '/_gt/es/sp333333/assets/my%20file.js',
    });

    const rawStale = matchChunkRequest(
      manifest,
      '/_gt/es/old11111/assets/raw%20key.js'
    );
    expect(rawStale).toMatchObject({
      kind: 'stale-hash',
      file: '/assets/raw%20key.js',
      canonicalUrl: '/_gt/es/rk444444/assets/raw%20key.js',
    });

    expect(matchChunkRequest(manifest, '/_gt/headers/manifest.json').kind).toBe(
      'pass'
    );
    expect(matchChunkRequest(manifest, '/_gt/switch').kind).toBe('pass');
    expect(matchChunkRequest(manifest, '/assets/app.js').kind).toBe('pass');
    expect(
      matchChunkRequest(manifest, '/_gt/bad_loc!/es222222/assets/app.js')
    ).toMatchObject({
      kind: 'invalid',
      status: 400,
    });
    expect(
      matchChunkRequest(manifest, '/_gt/es/x/assets/app.js')
    ).toMatchObject({
      kind: 'invalid',
      status: 400,
    });
    expect(
      matchChunkRequest(manifest, '/_gt/es/es222222/assets/vendor.js')
    ).toMatchObject({
      kind: 'invalid',
      status: 404,
    });
    expect(
      matchChunkRequest(manifest, '/_gt/es/es222222/_gt/headers/manifest.json')
    ).toMatchObject({
      kind: 'invalid',
      status: 404,
    });
    expect(
      matchChunkRequest(manifest, '/_gt/es/ex555555/assets/extra.js')
    ).toMatchObject({
      kind: 'invalid',
      status: 404,
    });
    expect(
      matchChunkRequest(manifest, '/_gt/es/es222222/assets/%2e%2e/app.js')
    ).toMatchObject({
      kind: 'invalid',
      status: 400,
    });
  });

  it('matches and validates /_gt/switch queries', () => {
    const ok = matchSwitchRequest(
      manifest,
      new URL('https://example.com/_gt/switch?locale=es&chunks=app,spaced,app')
    );
    expect(ok.kind).toBe('switch');
    if (ok.kind === 'switch') {
      expect(ok.chunks.map((c) => c.chunk.id)).toEqual(['app', 'spaced']);
    }

    expect(
      matchSwitchRequest(
        manifest,
        new URL('https://example.com/_gt/switch?locale=de&chunks=app')
      )
    ).toMatchObject({ kind: 'invalid', status: 400 });

    expect(
      matchSwitchRequest(
        manifest,
        new URL(
          'https://example.com/_gt/switch?locale=es&chunks=app,spaced,extra'
        )
      )
    ).toMatchObject({
      kind: 'invalid',
      status: 400,
      reason: 'batch-too-large',
    });

    expect(
      matchSwitchRequest(
        manifest,
        new URL('https://example.com/_gt/switch?locale=es&chunks=missing')
      )
    ).toMatchObject({ kind: 'invalid', status: 404 });
  });

  it('detects document navigations vs static assets and API calls', () => {
    expect(
      isDocumentNavigation(
        new Request('https://example.com/about', {
          headers: { accept: 'text/html,application/xhtml+xml' },
        }),
        '/about'
      )
    ).toBe(true);
    expect(
      isDocumentNavigation(
        new Request('https://example.com/api/data', {
          headers: { accept: 'application/json' },
        }),
        '/api/data'
      )
    ).toBe(false);
    expect(
      isDocumentNavigation(
        new Request('https://example.com/logo.png', {
          headers: { accept: 'text/html' },
        }),
        '/logo.png'
      )
    ).toBe(false);
    expect(
      isDocumentNavigation(
        new Request('https://example.com/app', {
          headers: { 'sec-fetch-dest': 'script' },
        }),
        '/app'
      )
    ).toBe(false);
  });
});
